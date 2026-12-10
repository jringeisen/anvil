//! Tauri commands exposed to the webview. Tokens are read from the Keychain
//! here and never returned to the frontend.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use reqwest::Method;
use serde_json::Value;
use tauri::State;

use crate::forge::models::{Org, Server, Site, User};
use crate::forge::{Client, ForgeError, RateLimiter, RawResponse};
use crate::secrets;
use crate::store::{Account, Store};

pub struct AppState {
    pub store: Mutex<Store>,
    /// Forge rate limits are per Forge user, so accounts sharing a user share a limiter.
    limiters: Mutex<HashMap<String, Arc<RateLimiter>>>,
}

impl AppState {
    pub fn new(store: Store) -> Self {
        Self { store: Mutex::new(store), limiters: Mutex::new(HashMap::new()) }
    }

    fn limiter(&self, forge_user_id: &str) -> Arc<RateLimiter> {
        self.limiters.lock().unwrap().entry(forge_user_id.to_string()).or_default().clone()
    }

    pub(crate) fn client(&self, account_id: i64) -> Result<Client, String> {
        let account = self.store.lock().unwrap().account(account_id).map_err(db)?;
        let token = secrets::get(&secrets::token_key(account_id))?;
        // Without a known Forge user, fall back to one limiter per account.
        let key = if account.forge_user_id.is_empty() {
            format!("account:{account_id}")
        } else {
            account.forge_user_id.clone()
        };
        Ok(Client::new(token, self.limiter(&key)))
    }
}

pub(crate) type CmdResult<T> = Result<T, String>;

fn db(e: rusqlite::Error) -> String {
    format!("Local database error: {e}")
}

pub(crate) fn forge(e: ForgeError) -> String {
    e.to_string()
}

/// Who a token belongs to, as far as the token's scopes let us see.
struct TokenIdentity {
    user_id: String,
    name: Option<String>,
    email: Option<String>,
}

/// Check that a token works. `GET user` needs its own scope, so a token
/// without it is still accepted if it can list organizations.
async fn verify_token(token: &str) -> CmdResult<TokenIdentity> {
    verify_token_at(crate::forge::DEFAULT_BASE_URL, token).await
}

async fn verify_token_at(base_url: &str, token: &str) -> CmdResult<TokenIdentity> {
    let client = Client::with_base_url(base_url, token.to_string(), Arc::new(RateLimiter::new()));
    match client.get::<User>("user").await {
        Ok(u) => Ok(TokenIdentity { user_id: u.id, name: u.attributes.name, email: u.attributes.email }),
        Err(ForgeError::Forbidden(_)) => match client.get_all::<Org>("orgs").await {
            Ok(_) => Ok(TokenIdentity { user_id: String::new(), name: None, email: None }),
            Err(ForgeError::Forbidden(msg)) => Err(format!(
                "Forge accepted this token, but it isn't allowed to read your user profile or your \
                 organizations (Forge said: \"{msg}\"). Edit the token's scopes in Forge so it can at \
                 least view organizations and servers, or create a new token."
            )),
            Err(e) => Err(forge(e)),
        },
        Err(e) => Err(forge(e)),
    }
}

/// Reject path segments that could escape the intended endpoint.
pub(crate) fn seg(s: &str) -> CmdResult<&str> {
    if s.is_empty() || !s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err(format!("Invalid identifier: {s:?}"));
    }
    Ok(s)
}

#[tauri::command]
pub fn list_accounts(state: State<'_, AppState>) -> CmdResult<Vec<Account>> {
    state.store.lock().unwrap().accounts().map_err(db)
}

#[tauri::command]
pub async fn add_account(
    state: State<'_, AppState>,
    label: String,
    color: String,
    token: String,
) -> CmdResult<Account> {
    let token = token.trim().to_string();
    let label = label.trim().to_string();
    if label.is_empty() || token.is_empty() {
        return Err("A label and an API token are required.".into());
    }
    // Validate the token before storing anything.
    let who = verify_token(&token).await?;

    let account = state
        .store
        .lock()
        .unwrap()
        .insert_account(&label, &color, &who.user_id, who.name.as_deref(), who.email.as_deref())
        .map_err(db)?;

    if let Err(e) = secrets::set(&secrets::token_key(account.id), &token) {
        let _ = state.store.lock().unwrap().delete_account(account.id);
        return Err(e);
    }
    Ok(account)
}

#[tauri::command]
pub fn update_account(state: State<'_, AppState>, id: i64, label: String, color: String) -> CmdResult<Account> {
    state.store.lock().unwrap().update_account(id, label.trim(), &color).map_err(db)
}

#[tauri::command]
pub async fn replace_token(state: State<'_, AppState>, id: i64, token: String) -> CmdResult<()> {
    let token = token.trim().to_string();
    let account = state.store.lock().unwrap().account(id).map_err(db)?;
    let who = verify_token(&token).await?;
    if !account.forge_user_id.is_empty() && !who.user_id.is_empty() && who.user_id != account.forge_user_id {
        return Err("That token belongs to a different Forge user than this account.".into());
    }
    secrets::set(&secrets::token_key(id), &token)
}

#[tauri::command]
pub fn remove_account(state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    secrets::delete(&secrets::token_key(id))?;
    state.store.lock().unwrap().delete_account(id).map_err(db)
}

#[tauri::command]
pub async fn list_orgs(state: State<'_, AppState>, account_id: i64) -> CmdResult<Vec<Org>> {
    state.client(account_id)?.get_all("orgs").await.map_err(forge)
}

#[tauri::command]
pub async fn list_servers(state: State<'_, AppState>, account_id: i64, org: String) -> CmdResult<Vec<Server>> {
    let path = format!("orgs/{}/servers", seg(&org)?);
    let servers: Vec<Server> = state.client(account_id)?.get_all(&path).await.map_err(forge)?;
    crate::search::index(&state, account_id, &org, "server", None, &crate::search::server_items(account_id, &org, &servers));
    Ok(servers)
}

#[tauri::command]
pub async fn get_server(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    server_id: String,
) -> CmdResult<Server> {
    let path = format!("orgs/{}/servers/{}", seg(&org)?, seg(&server_id)?);
    state.client(account_id)?.get(&path).await.map_err(forge)
}

#[tauri::command]
pub async fn list_sites(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    server_id: String,
) -> CmdResult<Vec<Site>> {
    let path = format!("orgs/{}/servers/{}/sites", seg(&org)?, seg(&server_id)?);
    let sites: Vec<Site> = state.client(account_id)?.get_all(&path).await.map_err(forge)?;
    let items = crate::search::site_items(account_id, &org, Some(&server_id), &sites);
    crate::search::index(&state, account_id, &org, "site", Some(&server_id), &items);
    Ok(sites)
}

/// Dev-only API explorer used to verify endpoint shapes against a real token.
#[tauri::command]
pub async fn api_request(
    state: State<'_, AppState>,
    account_id: i64,
    method: String,
    path: String,
    body: Option<Value>,
) -> CmdResult<RawResponse> {
    if !cfg!(debug_assertions) {
        return Err("The API explorer is only available in development builds.".into());
    }
    let method = Method::from_bytes(method.to_uppercase().as_bytes()).map_err(|e| e.to_string())?;
    if path.contains("..") || path.contains("://") {
        return Err("Path must be relative to the Forge API base URL.".into());
    }
    state.client(account_id)?.raw(method, &path, body.as_ref()).await.map_err(forge)
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use wiremock::matchers::path;
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::verify_token_at;

    fn forbidden() -> ResponseTemplate {
        ResponseTemplate::new(403).set_body_json(json!({"message": "Invalid scope(s) provided."}))
    }

    #[tokio::test]
    async fn token_without_user_scope_is_accepted_via_orgs() {
        let s = MockServer::start().await;
        Mock::given(path("/user")).respond_with(forbidden()).mount(&s).await;
        Mock::given(path("/orgs"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({"data": [], "meta": {}})))
            .mount(&s)
            .await;
        let who = verify_token_at(&s.uri(), "t").await.unwrap();
        assert!(who.user_id.is_empty());
    }

    #[tokio::test]
    async fn token_without_any_read_scope_explains_why() {
        let s = MockServer::start().await;
        Mock::given(path("/user")).respond_with(forbidden()).mount(&s).await;
        Mock::given(path("/orgs")).respond_with(forbidden()).mount(&s).await;
        let err = verify_token_at(&s.uri(), "t").await.err().unwrap();
        assert!(err.contains("Invalid scope(s) provided."), "{err}");
    }
}
