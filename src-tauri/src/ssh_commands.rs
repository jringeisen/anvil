//! SSH: Anvil's key, authorizing it on servers through Forge, and terminal sessions.

use std::path::PathBuf;
use std::sync::Mutex;

use reqwest::Method;
use serde::Serialize;
use serde_json::{Value, json};
use tauri::State;
use tauri::ipc::{Channel, InvokeResponseBody};

use crate::commands::{AppState, CmdResult, forge, seg};
use crate::forge::Resource;
use crate::forge::models::Server;
use crate::ssh_identity::{self, Identity};
use crate::terminal::{self, ExitInfo, SshTarget, Terminals};

pub struct SshState {
    app_dir: PathBuf,
    identity: Mutex<Option<Identity>>,
    pub terminals: Terminals,
}

impl SshState {
    pub fn new(app_dir: PathBuf) -> Self {
        Self { app_dir, identity: Mutex::new(None), terminals: Terminals::default() }
    }

    fn identity(&self) -> CmdResult<Identity> {
        let mut cached = self.identity.lock().unwrap();
        if let Some(id) = cached.as_ref() {
            return Ok(id.clone());
        }
        let id = ssh_identity::load_or_create(&self.app_dir)?;
        *cached = Some(id.clone());
        Ok(id)
    }
}

fn check_user(user: &str) -> CmdResult<()> {
    if terminal::valid_user(user) { Ok(()) } else { Err(format!("Invalid server user: {user:?}")) }
}

/// Resolve host and port from Forge's own record of the server.
async fn resolve_target(app: &AppState, account_id: i64, org: &str, server_id: &str, user: &str) -> CmdResult<SshTarget> {
    check_user(user)?;
    let path = format!("orgs/{}/servers/{}", seg(org)?, seg(server_id)?);
    let server: Server = app.client(account_id)?.get(&path).await.map_err(forge)?;
    let ip = server.attributes.ip_address.as_deref().unwrap_or_default();
    let host = ip.parse().map_err(|_| format!("Forge has no usable IP address for this server ({ip:?})."))?;
    Ok(SshTarget { host, port: server.attributes.ssh_port.unwrap_or(22), user: user.to_string() })
}

#[tauri::command]
pub fn ssh_identity(ssh: State<'_, SshState>) -> CmdResult<Identity> {
    ssh.identity()
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyStatus {
    /// Forge's key id, when Anvil's key is registered on the server.
    key_id: Option<String>,
    /// Forge's install status for the key, e.g. "installing" / "installed".
    status: Option<String>,
    user: Option<String>,
}

#[tauri::command]
pub async fn ssh_key_status(
    app: State<'_, AppState>,
    ssh: State<'_, SshState>,
    account_id: i64,
    org: String,
    server_id: String,
) -> CmdResult<KeyStatus> {
    let identity = ssh.identity()?;
    let path = format!("orgs/{}/servers/{}/ssh-keys", seg(&org)?, seg(&server_id)?);
    let keys: Vec<Resource<Value>> = app.client(account_id)?.get_all(&path).await.map_err(forge)?;
    let ours = keys
        .into_iter()
        .find(|k| k.attributes.get("name").and_then(Value::as_str) == Some(identity.key_name.as_str()));
    let text = |k: &Resource<Value>, f: &str| k.attributes.get(f).and_then(Value::as_str).map(str::to_string);
    Ok(match ours {
        Some(k) => KeyStatus { status: text(&k, "status"), user: text(&k, "user"), key_id: Some(k.id) },
        None => KeyStatus { key_id: None, status: None, user: None },
    })
}

/// Register Anvil's public key on a server via Forge (installed asynchronously).
#[tauri::command]
pub async fn authorize_ssh_key(
    app: State<'_, AppState>,
    ssh: State<'_, SshState>,
    account_id: i64,
    org: String,
    server_id: String,
    user: String,
) -> CmdResult<()> {
    check_user(&user)?;
    let identity = ssh.identity()?;
    let path = format!("orgs/{}/servers/{}/ssh-keys", seg(&org)?, seg(&server_id)?);
    let body = json!({ "name": identity.key_name, "key": identity.public_key, "user": user });
    app.client(account_id)?.write(Method::POST, &path, Some(&body)).await.map(|_| ()).map_err(forge)
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn terminal_open(
    app: State<'_, AppState>,
    ssh: State<'_, SshState>,
    account_id: i64,
    org: String,
    server_id: String,
    user: String,
    cols: u16,
    rows: u16,
    on_data: Channel<InvokeResponseBody>,
    on_exit: Channel<ExitInfo>,
) -> CmdResult<u32> {
    let target = resolve_target(&app, account_id, &org, &server_id, &user).await?;
    let identity = ssh.identity()?;
    ssh.terminals.open(&target, &identity.key_path, cols, rows, on_data, on_exit)
}

#[tauri::command]
pub fn terminal_write(ssh: State<'_, SshState>, id: u32, data: String) -> CmdResult<()> {
    ssh.terminals.write(id, &data)
}

#[tauri::command]
pub fn terminal_resize(ssh: State<'_, SshState>, id: u32, cols: u16, rows: u16) -> CmdResult<()> {
    ssh.terminals.resize(id, cols, rows)
}

#[tauri::command]
pub fn terminal_close(ssh: State<'_, SshState>, id: u32) {
    ssh.terminals.close(id);
}

/// Fallback: open the same ssh session in Terminal.app.
#[tauri::command]
pub async fn open_in_terminal_app(
    app: State<'_, AppState>,
    ssh: State<'_, SshState>,
    account_id: i64,
    org: String,
    server_id: String,
    user: String,
) -> CmdResult<()> {
    let target = resolve_target(&app, account_id, &org, &server_id, &user).await?;
    let identity = ssh.identity()?;
    let line = terminal::ssh_command_line(&target, &identity.key_path);
    // AppleScript string literal: escape backslashes and double quotes.
    let script_arg = line.replace('\\', "\\\\").replace('"', "\\\"");
    let status = std::process::Command::new("/usr/bin/osascript")
        .args([
            "-e",
            &format!("tell application \"Terminal\" to do script \"{script_arg}\""),
            "-e",
            "tell application \"Terminal\" to activate",
        ])
        .status()
        .map_err(|e| format!("Could not open Terminal.app: {e}"))?;
    if status.success() { Ok(()) } else { Err("Terminal.app refused to open the session.".into()) }
}
