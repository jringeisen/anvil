//! Server operations: power, services, PHP, recipes and OS package updates.
//! Allowed values mirror the enums in docs/forge-openapi.json.

use reqwest::Method;
use serde::Serialize;
use serde_json::{Value, json};
use tauri::State;

use crate::commands::{AppState, CmdResult, forge, seg};
use crate::forge::{Client, Resource};

type Res = Resource<Value>;

fn server_path(org: &str, server_id: &str, rest: &str) -> CmdResult<String> {
    Ok(format!("orgs/{}/servers/{}{}", seg(org)?, seg(server_id)?, rest))
}

/// Which actions Forge accepts for each target (from the OpenAPI enums).
fn allowed_actions(service: &str) -> Option<&'static [&'static str]> {
    Some(match service {
        "server" => &["reboot", "power-cycle"],
        "nginx" | "mysql" | "postgres" => &["reboot", "stop"],
        "redis" | "supervisor" => &["reboot"],
        "php" => &["reboot", "reload"],
        _ => return None,
    })
}

/// `php84` style identifiers, as used by service actions and installs.
fn valid_php_id(v: &str) -> bool {
    v.strip_prefix("php").is_some_and(|n| (1..=3).contains(&n.len()) && n.chars().all(|c| c.is_ascii_digit()))
}

/// `8.4` style versions, as used when setting CLI/site defaults.
fn valid_php_version(v: &str) -> bool {
    matches!(v.split_once('.'), Some((a, b)) if !a.is_empty() && !b.is_empty() && a.len() <= 2 && b.len() <= 2
        && a.chars().chain(b.chars()).all(|c| c.is_ascii_digit()))
}

// ---- Power and services -----------------------------------------------------

#[tauri::command]
pub async fn server_action(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    server_id: String,
    action: String,
) -> CmdResult<()> {
    service_action(state, account_id, org, server_id, "server".into(), action, None).await
}

/// Restart (`reboot`), stop or reload a service. `service` is "server" for the machine itself.
#[tauri::command]
pub async fn service_action(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    server_id: String,
    service: String,
    action: String,
    version: Option<String>,
) -> CmdResult<()> {
    let allowed = allowed_actions(&service).ok_or_else(|| format!("Unknown service: {service}"))?;
    if !allowed.contains(&action.as_str()) {
        return Err(format!("{service} does not support the action {action:?}"));
    }
    let mut body = json!({ "action": action });
    let path = if service == "server" {
        server_path(&org, &server_id, "/actions")?
    } else {
        if service == "php" {
            let v = version.filter(|v| valid_php_id(v)).ok_or("A PHP version such as php84 is required.")?;
            body["version"] = json!(v);
        }
        server_path(&org, &server_id, &format!("/services/{service}/actions"))?
    };
    state.client(account_id)?.write(Method::POST, &path, Some(&body)).await.map(|_| ()).map_err(forge)
}

// ---- Server events (used to follow service actions to completion) ---------------

/// The most recent server events, newest first.
#[tauri::command]
pub async fn server_events(state: State<'_, AppState>, account_id: i64, org: String, server_id: String) -> CmdResult<Vec<Res>> {
    let path = server_path(&org, &server_id, "/events")?;
    let query = [("sort", "-created_at".to_string()), ("page[size]", "10".to_string())];
    state.client(account_id)?.get_query(&path, &query).await.map_err(forge)
}

#[tauri::command]
pub async fn server_event_output(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    server_id: String,
    event_id: String,
) -> CmdResult<String> {
    let path = server_path(&org, &server_id, &format!("/events/{}/output", seg(&event_id)?))?;
    let r: Res = state.client(account_id)?.get(&path).await.map_err(forge)?;
    Ok(r.attributes.get("output").and_then(Value::as_str).unwrap_or_default().to_string())
}

// ---- PHP --------------------------------------------------------------------

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhpOverview {
    versions: Vec<Res>,
    cli: Option<Res>,
    site: Option<Res>,
}

#[tauri::command]
pub async fn php_overview(state: State<'_, AppState>, account_id: i64, org: String, server_id: String) -> CmdResult<PhpOverview> {
    let client = state.client(account_id)?;
    let (versions_path, cli_path, site_path) = (
        server_path(&org, &server_id, "/php/versions")?,
        server_path(&org, &server_id, "/php/cli-version")?,
        server_path(&org, &server_id, "/php/site-version")?,
    );
    let (versions, cli, site) = tokio::join!(
        client.get_all::<Res>(&versions_path),
        client.get::<Res>(&cli_path),
        client.get::<Res>(&site_path),
    );
    Ok(PhpOverview { versions: versions.map_err(forge)?, cli: cli.ok(), site: site.ok() })
}

#[tauri::command]
pub async fn install_php(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    server_id: String,
    version: String,
    cli_default: bool,
    site_default: bool,
) -> CmdResult<()> {
    if !valid_php_id(&version) {
        return Err(format!("Invalid PHP version: {version}"));
    }
    let body = json!({ "version": version, "cli_default": cli_default, "site_default": site_default });
    let path = server_path(&org, &server_id, "/php/versions")?;
    state.client(account_id)?.write(Method::POST, &path, Some(&body)).await.map(|_| ()).map_err(forge)
}

/// Set the default PHP for the CLI (`kind = "cli"`) or for new sites (`kind = "site"`).
#[tauri::command]
pub async fn set_php_default(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    server_id: String,
    kind: String,
    version: String,
) -> CmdResult<()> {
    let rest = match kind.as_str() {
        "cli" => "/php/cli-version",
        "site" => "/php/site-version",
        _ => return Err(format!("Unknown PHP default: {kind}")),
    };
    if !valid_php_version(&version) {
        return Err(format!("Invalid PHP version: {version}"));
    }
    let path = server_path(&org, &server_id, rest)?;
    let body = json!({ "php_version": version });
    state.client(account_id)?.write(Method::PUT, &path, Some(&body)).await.map(|_| ()).map_err(forge)
}

// ---- Recipes ------------------------------------------------------------------

fn recipe_user(user: &str) -> CmdResult<&str> {
    match user {
        "root" | "forge" => Ok(user),
        _ => Err(format!("Recipes run as root or forge, not {user:?}")),
    }
}

fn server_ids(ids: &[String]) -> CmdResult<Vec<i64>> {
    if ids.is_empty() {
        return Err("Choose at least one server.".into());
    }
    ids.iter().map(|s| s.parse::<i64>().map_err(|_| format!("Invalid server id: {s}"))).collect()
}

#[tauri::command]
pub async fn list_recipes(state: State<'_, AppState>, account_id: i64, org: String) -> CmdResult<Vec<Res>> {
    state.client(account_id)?.get_all(&format!("orgs/{}/recipes", seg(&org)?)).await.map_err(forge)
}

#[tauri::command]
pub async fn save_recipe(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    recipe_id: Option<String>,
    name: String,
    user: String,
    script: String,
) -> CmdResult<Value> {
    let name = name.trim();
    if name.is_empty() || script.trim().is_empty() {
        return Err("A recipe needs a name and a script.".into());
    }
    let body = json!({ "name": name, "user": recipe_user(&user)?, "script": script });
    let client = state.client(account_id)?;
    match recipe_id {
        Some(id) => {
            let path = format!("orgs/{}/recipes/{}", seg(&org)?, seg(&id)?);
            client.write(Method::PUT, &path, Some(&body)).await
        }
        None => client.write(Method::POST, &format!("orgs/{}/recipes", seg(&org)?), Some(&body)).await,
    }
    .map_err(forge)
}

#[tauri::command]
pub async fn delete_recipe(state: State<'_, AppState>, account_id: i64, org: String, recipe_id: String) -> CmdResult<()> {
    let path = format!("orgs/{}/recipes/{}", seg(&org)?, seg(&recipe_id)?);
    state.client(account_id)?.write(Method::DELETE, &path, None).await.map(|_| ()).map_err(forge)
}

async fn run_recipe_on(client: &Client, org: &str, recipe_id: &str, servers: &[i64]) -> CmdResult<()> {
    let path = format!("orgs/{}/recipes/{}/runs", seg(org)?, seg(recipe_id)?);
    client.write(Method::POST, &path, Some(&json!({ "servers": servers }))).await.map(|_| ()).map_err(forge)
}

#[tauri::command]
pub async fn run_recipe(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    recipe_id: String,
    server_list: Vec<String>,
) -> CmdResult<()> {
    let servers = server_ids(&server_list)?;
    run_recipe_on(&state.client(account_id)?, &org, &recipe_id, &servers).await
}

/// Most recent runs of a recipe (first page), output included.
#[tauri::command]
pub async fn recipe_runs(state: State<'_, AppState>, account_id: i64, org: String, recipe_id: String) -> CmdResult<Vec<Res>> {
    let path = format!("orgs/{}/recipes/{}/runs", seg(&org)?, seg(&recipe_id)?);
    state.client(account_id)?.get(&path).await.map_err(forge)
}

// ---- OS package updates -------------------------------------------------------

pub const OS_UPDATE_RECIPE_NAME: &str = "Anvil: Update OS packages";

/// Non-interactive, conservative upgrade: keeps existing config files and never
/// removes packages beyond autoremove. Prints a marker if a reboot is needed.
pub const OS_UPDATE_SCRIPT: &str = r#"set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get -y -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold" upgrade
apt-get -y autoremove
if [ -f /var/run/reboot-required ]; then
  echo "ANVIL_REBOOT_REQUIRED"
  cat /var/run/reboot-required.pkgs 2>/dev/null || true
fi
"#;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OsUpdateRecipe {
    name: &'static str,
    script: &'static str,
    /// Set once the recipe exists in the org.
    recipe_id: Option<String>,
}

fn find_os_recipe(recipes: &[Res]) -> Option<&Res> {
    recipes.iter().find(|r| r.attributes.get("name").and_then(Value::as_str) == Some(OS_UPDATE_RECIPE_NAME))
}

#[tauri::command]
pub async fn os_update_recipe(state: State<'_, AppState>, account_id: i64, org: String) -> CmdResult<OsUpdateRecipe> {
    let recipes: Vec<Res> =
        state.client(account_id)?.get_all(&format!("orgs/{}/recipes", seg(&org)?)).await.map_err(forge)?;
    Ok(OsUpdateRecipe {
        name: OS_UPDATE_RECIPE_NAME,
        script: OS_UPDATE_SCRIPT,
        recipe_id: find_os_recipe(&recipes).map(|r| r.id.clone()),
    })
}

/// Make sure Anvil's root recipe exists with the current script, then run it.
/// Returns the recipe id so the UI can follow the run.
#[tauri::command]
pub async fn run_os_update(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    server_list: Vec<String>,
) -> CmdResult<String> {
    let servers = server_ids(&server_list)?;
    let client = state.client(account_id)?;
    let org_seg = seg(&org)?;
    let recipes: Vec<Res> = client.get_all(&format!("orgs/{org_seg}/recipes")).await.map_err(forge)?;
    let body = json!({ "name": OS_UPDATE_RECIPE_NAME, "user": "root", "script": OS_UPDATE_SCRIPT });

    let recipe_id = match find_os_recipe(&recipes) {
        Some(r) => {
            let current = (r.attributes.get("script").and_then(Value::as_str), r.attributes.get("user").and_then(Value::as_str));
            if current != (Some(OS_UPDATE_SCRIPT), Some("root")) {
                let path = format!("orgs/{org_seg}/recipes/{}", seg(&r.id)?);
                client.write(Method::PUT, &path, Some(&body)).await.map_err(forge)?;
            }
            r.id.clone()
        }
        None => {
            let created = client.write(Method::POST, &format!("orgs/{org_seg}/recipes"), Some(&body)).await.map_err(forge)?;
            match &created["data"]["id"] {
                Value::String(s) => s.clone(),
                Value::Number(n) => n.to_string(),
                _ => return Err("Forge did not return the new recipe's id.".into()),
            }
        }
    };
    run_recipe_on(&client, &org, &recipe_id, &servers).await?;
    Ok(recipe_id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_spec_actions_are_allowed() {
        assert!(allowed_actions("server").unwrap().contains(&"power-cycle"));
        assert!(!allowed_actions("redis").unwrap().contains(&"stop"));
        assert!(allowed_actions("../user").is_none());
    }

    #[test]
    fn validates_php_versions() {
        assert!(valid_php_id("php84") && valid_php_id("php56"));
        assert!(!valid_php_id("php") && !valid_php_id("8.4") && !valid_php_id("php8.4"));
        assert!(valid_php_version("8.4") && valid_php_version("7.10"));
        assert!(!valid_php_version("php84") && !valid_php_version("8") && !valid_php_version("8.x"));
    }

    #[test]
    fn recipe_runs_need_numeric_servers() {
        assert_eq!(server_ids(&["12".into(), "34".into()]).unwrap(), [12, 34]);
        assert!(server_ids(&[]).is_err());
        assert!(server_ids(&["12; rm".into()]).is_err());
        assert!(recipe_user("admin").is_err());
    }

    #[test]
    fn os_update_script_is_non_interactive() {
        assert!(OS_UPDATE_SCRIPT.contains("DEBIAN_FRONTEND=noninteractive"));
        assert!(OS_UPDATE_SCRIPT.contains("--force-confold"));
        assert!(!OS_UPDATE_SCRIPT.contains("dist-upgrade"));
    }
}
