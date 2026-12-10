//! Generic CRUD for server sub-resources (background processes, scheduled jobs,
//! databases, database users, backups, monitors, firewall rules). Each kind maps
//! to a fixed path and only the operations the OpenAPI spec defines for it.

use reqwest::Method;
use serde_json::{Value, json};
use tauri::State;

use crate::commands::{AppState, CmdResult, forge, seg};
use crate::forge::{ForgeError, Resource};

type Res = Resource<Value>;

#[derive(Debug, Clone, Copy, PartialEq)]
enum Kind {
    BackgroundProcesses,
    ScheduledJobs,
    Databases,
    DatabaseUsers,
    Backups,
    Monitors,
    FirewallRules,
}

impl Kind {
    fn parse(s: &str) -> CmdResult<Self> {
        Ok(match s {
            "background-processes" => Self::BackgroundProcesses,
            "scheduled-jobs" => Self::ScheduledJobs,
            "databases" => Self::Databases,
            "database-users" => Self::DatabaseUsers,
            "backups" => Self::Backups,
            "monitors" => Self::Monitors,
            "firewall-rules" => Self::FirewallRules,
            _ => return Err(format!("Unknown resource type: {s}")),
        })
    }

    fn path(self) -> &'static str {
        match self {
            Self::BackgroundProcesses => "background-processes",
            Self::ScheduledJobs => "scheduled-jobs",
            Self::Databases => "database/schemas",
            Self::DatabaseUsers => "database/users",
            Self::Backups => "database/backups",
            Self::Monitors => "monitors",
            Self::FirewallRules => "firewall-rules",
        }
    }

    fn can_update(self) -> bool {
        matches!(self, Self::BackgroundProcesses | Self::DatabaseUsers | Self::Backups)
    }

    /// Actions accepted by `POST {kind}/{id}/actions`.
    fn actions(self) -> &'static [&'static str] {
        match self {
            Self::BackgroundProcesses => &["restart", "stop", "start", "empty-log"],
            _ => &[],
        }
    }

    /// Sub-path and attribute holding the text for `{kind}/{id}/{log|output}`.
    fn text(self) -> Option<(&'static str, &'static str)> {
        match self {
            Self::BackgroundProcesses => Some(("log", "content")),
            Self::ScheduledJobs => Some(("output", "output")),
            _ => None,
        }
    }
}

#[derive(Clone, Copy)]
enum Op {
    List,
    Create,
    Update,
    Delete,
    Action,
    Text,
}

impl Kind {
    /// The token scope Forge requires, per the OpenAPI spec, for better 403 messages.
    fn scope(self, op: Op) -> &'static str {
        use Kind::*;
        use Op::*;
        match (self, op) {
            (FirewallRules, _) => "server:manage-network",
            (_, List) => "server:view",
            (BackgroundProcesses, Delete) => "server:delete-daemons",
            (BackgroundProcesses, _) => "server:create-daemons",
            (ScheduledJobs, Delete) => "server:delete-schedulers",
            (ScheduledJobs, Text) => "server:view",
            (ScheduledJobs, _) => "server:create-schedulers",
            (Databases | DatabaseUsers, Delete) => "server:delete-databases",
            (Databases | DatabaseUsers, _) => "server:create-databases",
            (Backups, Delete) => "server:delete-backups",
            (Backups, _) => "server:create-backups",
            (Monitors, Delete) => "server:delete-monitors",
            (Monitors, _) => "server:create-monitors",
        }
    }
}

/// Map a Forge error, naming the missing scope when Forge says it's forbidden.
fn err(scope: &'static str) -> impl Fn(ForgeError) -> String {
    move |e| match e {
        ForgeError::Forbidden(_) => format!("This API token is missing the {scope} scope. Add it to the token in Forge (or replace the token in Anvil's account settings)."),
        e => forge(e),
    }
}

fn base(org: &str, server_id: &str, kind: Kind) -> CmdResult<String> {
    Ok(format!("orgs/{}/servers/{}/{}", seg(org)?, seg(server_id)?, kind.path()))
}

fn object(body: Value) -> CmdResult<Value> {
    if body.is_object() { Ok(body) } else { Err("Request body must be a JSON object.".into()) }
}

#[tauri::command]
pub async fn server_resources(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    server_id: String,
    kind: String,
) -> CmdResult<Vec<Res>> {
    let kind = Kind::parse(&kind)?;
    let path = base(&org, &server_id, kind)?;
    state.client(account_id)?.get_all(&path).await.map_err(err(kind.scope(Op::List)))
}

#[tauri::command]
pub async fn create_server_resource(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    server_id: String,
    kind: String,
    body: Value,
) -> CmdResult<Value> {
    let kind = Kind::parse(&kind)?;
    let path = base(&org, &server_id, kind)?;
    state.client(account_id)?.write(Method::POST, &path, Some(&object(body)?)).await.map_err(err(kind.scope(Op::Create)))
}

#[tauri::command]
pub async fn update_server_resource(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    server_id: String,
    kind: String,
    id: String,
    body: Value,
) -> CmdResult<Value> {
    let kind = Kind::parse(&kind)?;
    if !kind.can_update() {
        return Err("Forge does not support editing this; delete and re-create it instead.".into());
    }
    let path = format!("{}/{}", base(&org, &server_id, kind)?, seg(&id)?);
    state.client(account_id)?.write(Method::PUT, &path, Some(&object(body)?)).await.map_err(err(kind.scope(Op::Update)))
}

#[tauri::command]
pub async fn delete_server_resource(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    server_id: String,
    kind: String,
    id: String,
) -> CmdResult<()> {
    let kind = Kind::parse(&kind)?;
    let path = format!("{}/{}", base(&org, &server_id, kind)?, seg(&id)?);
    state.client(account_id)?.write(Method::DELETE, &path, None).await.map(|_| ()).map_err(err(kind.scope(Op::Delete)))
}

#[tauri::command]
pub async fn server_resource_action(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    server_id: String,
    kind: String,
    id: String,
    action: String,
) -> CmdResult<()> {
    let kind = Kind::parse(&kind)?;
    if !kind.actions().contains(&action.as_str()) {
        return Err(format!("Action {action:?} is not available here."));
    }
    let path = format!("{}/{}/actions", base(&org, &server_id, kind)?, seg(&id)?);
    state.client(account_id)?.write(Method::POST, &path, Some(&json!({ "action": action }))).await.map(|_| ()).map_err(err(kind.scope(Op::Action)))
}

/// Background process log or scheduled job output.
#[tauri::command]
pub async fn server_resource_text(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    server_id: String,
    kind: String,
    id: String,
) -> CmdResult<String> {
    let kind = Kind::parse(&kind)?;
    let (sub, attr) = kind.text().ok_or("This has no log or output.")?;
    let path = format!("{}/{}/{}", base(&org, &server_id, kind)?, seg(&id)?, sub);
    let r: Res = state.client(account_id)?.get(&path).await.map_err(err(kind.scope(Op::Text)))?;
    Ok(r.attributes.get(attr).and_then(Value::as_str).unwrap_or_default().to_string())
}

/// Pull databases created outside Forge into Forge's list.
#[tauri::command]
pub async fn sync_databases(state: State<'_, AppState>, account_id: i64, org: String, server_id: String) -> CmdResult<()> {
    let path = format!("{}/synchronizations", base(&org, &server_id, Kind::Databases)?);
    state.client(account_id)?.write(Method::POST, &path, None).await.map(|_| ()).map_err(err("server:create-databases"))
}

// ---- Backups --------------------------------------------------------------------

#[tauri::command]
pub async fn backup_instances(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    server_id: String,
    config_id: String,
) -> CmdResult<Vec<Res>> {
    let path = format!("{}/{}/instances", base(&org, &server_id, Kind::Backups)?, seg(&config_id)?);
    state.client(account_id)?.get_all(&path).await.map_err(err("server:create-backups"))
}

#[tauri::command]
pub async fn run_backup(state: State<'_, AppState>, account_id: i64, org: String, server_id: String, config_id: String) -> CmdResult<()> {
    let path = format!("{}/{}/instances", base(&org, &server_id, Kind::Backups)?, seg(&config_id)?);
    state.client(account_id)?.write(Method::POST, &path, None).await.map(|_| ()).map_err(err("server:create-backups"))
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn restore_backup(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    server_id: String,
    config_id: String,
    backup_id: String,
    database_id: i64,
) -> CmdResult<()> {
    let path = format!(
        "{}/{}/instances/{}/restores",
        base(&org, &server_id, Kind::Backups)?,
        seg(&config_id)?,
        seg(&backup_id)?
    );
    state
        .client(account_id)?
        .write(Method::POST, &path, Some(&json!({ "database_id": database_id })))
        .await
        .map(|_| ())
        .map_err(err("server:create-backups"))
}

#[tauri::command]
pub async fn delete_backup(
    state: State<'_, AppState>,
    account_id: i64,
    org: String,
    server_id: String,
    config_id: String,
    backup_id: String,
) -> CmdResult<()> {
    let path = format!("{}/{}/instances/{}", base(&org, &server_id, Kind::Backups)?, seg(&config_id)?, seg(&backup_id)?);
    state.client(account_id)?.write(Method::DELETE, &path, None).await.map(|_| ()).map_err(err("server:delete-backups"))
}

#[tauri::command]
pub async fn storage_providers(state: State<'_, AppState>, account_id: i64, org: String) -> CmdResult<Vec<Res>> {
    state.client(account_id)?.get_all(&format!("orgs/{}/storage-providers", seg(&org)?)).await.map_err(err("storage:manage"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_kinds_to_spec_paths() {
        assert_eq!(base("acme", "1", Kind::parse("databases").unwrap()).unwrap(), "orgs/acme/servers/1/database/schemas");
        assert_eq!(base("acme", "1", Kind::parse("backups").unwrap()).unwrap(), "orgs/acme/servers/1/database/backups");
        assert!(Kind::parse("../../user").is_err());
    }

    #[test]
    fn only_spec_operations_are_allowed() {
        assert!(Kind::BackgroundProcesses.actions().contains(&"empty-log"));
        assert!(Kind::Monitors.actions().is_empty());
        assert!(!Kind::FirewallRules.can_update() && Kind::DatabaseUsers.can_update());
        assert!(Kind::Databases.text().is_none());
        assert!(object(json!([1])).is_err());
        assert_eq!(Kind::FirewallRules.scope(Op::List), "server:manage-network");
        assert_eq!(Kind::BackgroundProcesses.scope(Op::Text), "server:create-daemons");
        assert_eq!(Kind::Monitors.scope(Op::List), "server:view");
        let msg = err("server:view")(ForgeError::Forbidden("Invalid scope(s) provided.".into()));
        assert!(msg.contains("server:view"));
    }
}
