//! Site-level commands: deployments, deploy script, environment and site commands.
//! Paths and bodies follow docs/forge-openapi.json.

use reqwest::Method;
use serde::Deserialize;
use serde_json::{Value, json};
use tauri::State;

use crate::commands::{AppState, CmdResult, forge, seg};
use crate::forge::Resource;

type Res = Resource<Value>;

/// Identifies one site of one client account.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SiteRef {
    account_id: i64,
    org: String,
    server_id: String,
    site_id: String,
}

impl SiteRef {
    fn path(&self, rest: &str) -> CmdResult<String> {
        Ok(format!(
            "orgs/{}/servers/{}/sites/{}{}",
            seg(&self.org)?,
            seg(&self.server_id)?,
            seg(&self.site_id)?,
            rest
        ))
    }
}

/// Pull a string attribute such as `output` or `content` out of a resource.
fn attr_string(r: &Res, key: &str) -> String {
    r.attributes.get(key).and_then(Value::as_str).unwrap_or_default().to_string()
}

#[tauri::command]
pub async fn get_site(state: State<'_, AppState>, site: SiteRef) -> CmdResult<Res> {
    state.client(site.account_id)?.get(&site.path("")?).await.map_err(forge)
}

/// Most recent deployments (first page only: history can be long and the rate limit is tight).
#[tauri::command]
pub async fn list_deployments(state: State<'_, AppState>, site: SiteRef) -> CmdResult<Vec<Res>> {
    state.client(site.account_id)?.get(&site.path("/deployments")?).await.map_err(forge)
}

#[tauri::command]
pub async fn deploy_site(state: State<'_, AppState>, site: SiteRef) -> CmdResult<Value> {
    state
        .client(site.account_id)?
        .write(Method::POST, &site.path("/deployments")?, None)
        .await
        .map_err(forge)
}

#[tauri::command]
pub async fn deployment_status(state: State<'_, AppState>, site: SiteRef) -> CmdResult<Res> {
    state.client(site.account_id)?.get(&site.path("/deployments/status")?).await.map_err(forge)
}

/// Clears a stuck "deploying" state in Forge.
#[tauri::command]
pub async fn reset_deployment_status(state: State<'_, AppState>, site: SiteRef) -> CmdResult<()> {
    state
        .client(site.account_id)?
        .write(Method::DELETE, &site.path("/deployments/status")?, None)
        .await
        .map(|_| ())
        .map_err(forge)
}

#[tauri::command]
pub async fn deployment_log(state: State<'_, AppState>, site: SiteRef, deployment_id: String) -> CmdResult<String> {
    let path = site.path(&format!("/deployments/{}/log", seg(&deployment_id)?))?;
    let r: Res = state.client(site.account_id)?.get(&path).await.map_err(forge)?;
    Ok(attr_string(&r, "output"))
}

#[tauri::command]
pub async fn get_deploy_script(state: State<'_, AppState>, site: SiteRef) -> CmdResult<Res> {
    state.client(site.account_id)?.get(&site.path("/deployments/script")?).await.map_err(forge)
}

#[tauri::command]
pub async fn update_deploy_script(
    state: State<'_, AppState>,
    site: SiteRef,
    content: String,
    auto_source: Option<bool>,
) -> CmdResult<()> {
    let mut body = json!({ "content": content });
    if let Some(a) = auto_source {
        body["auto_source"] = json!(a);
    }
    state
        .client(site.account_id)?
        .write(Method::PUT, &site.path("/deployments/script")?, Some(&body))
        .await
        .map(|_| ())
        .map_err(forge)
}

#[tauri::command]
pub async fn get_environment(state: State<'_, AppState>, site: SiteRef) -> CmdResult<String> {
    let r: Res = state.client(site.account_id)?.get(&site.path("/environment")?).await.map_err(forge)?;
    Ok(attr_string(&r, "content"))
}

#[tauri::command]
pub async fn update_environment(state: State<'_, AppState>, site: SiteRef, content: String) -> CmdResult<()> {
    state
        .client(site.account_id)?
        .write(Method::PUT, &site.path("/environment")?, Some(&json!({ "environment": content })))
        .await
        .map(|_| ())
        .map_err(forge)
}

#[tauri::command]
pub async fn list_site_commands(state: State<'_, AppState>, site: SiteRef) -> CmdResult<Vec<Res>> {
    state.client(site.account_id)?.get(&site.path("/commands")?).await.map_err(forge)
}

/// Queues a command on the server (Forge answers 202 with no body).
#[tauri::command]
pub async fn run_site_command(state: State<'_, AppState>, site: SiteRef, command: String) -> CmdResult<()> {
    let command = command.trim();
    if command.is_empty() {
        return Err("Enter a command to run.".into());
    }
    state
        .client(site.account_id)?
        .write(Method::POST, &site.path("/commands")?, Some(&json!({ "command": command })))
        .await
        .map(|_| ())
        .map_err(forge)
}

#[tauri::command]
pub async fn site_command_output(state: State<'_, AppState>, site: SiteRef, command_id: String) -> CmdResult<String> {
    let path = site.path(&format!("/commands/{}/output", seg(&command_id)?))?;
    let r: Res = state.client(site.account_id)?.get(&path).await.map_err(forge)?;
    Ok(attr_string(&r, "output"))
}

#[cfg(test)]
mod tests {
    use super::SiteRef;

    fn site(org: &str, server: &str, site: &str) -> SiteRef {
        SiteRef { account_id: 1, org: org.into(), server_id: server.into(), site_id: site.into() }
    }

    #[test]
    fn builds_site_paths() {
        assert_eq!(
            site("acme", "12", "34").path("/deployments/script").unwrap(),
            "orgs/acme/servers/12/sites/34/deployments/script"
        );
    }

    #[test]
    fn rejects_path_injection() {
        assert!(site("acme", "12/../../user", "34").path("").is_err());
        assert!(site("acme", "12", "34?x=1").path("").is_err());
    }
}
