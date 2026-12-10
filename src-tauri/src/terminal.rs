//! Embedded SSH sessions: the system `ssh` binary runs in a pseudo-terminal and
//! its output is streamed to xterm.js over a Tauri channel as raw bytes.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::IpAddr;
use std::path::Path;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize, native_pty_system};
use serde::Serialize;
use tauri::ipc::{Channel, InvokeResponseBody};

/// Where and as whom to connect. Built in Rust from Forge's server record,
/// never from free-form frontend input.
#[derive(Debug, Clone)]
pub struct SshTarget {
    pub host: IpAddr,
    pub port: u16,
    pub user: String,
}

/// Linux usernames as Forge creates them (`forge`, isolated site users).
pub fn valid_user(user: &str) -> bool {
    let mut chars = user.chars();
    matches!(chars.next(), Some(c) if c.is_ascii_lowercase() || c == '_')
        && user.len() <= 32
        && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-')
}

/// Arguments for `/usr/bin/ssh`. Host keys use the user's normal known_hosts,
/// so first connections show ssh's usual fingerprint prompt in the terminal.
pub fn ssh_args(target: &SshTarget, key_path: &Path) -> Vec<String> {
    vec![
        "-i".into(),
        key_path.display().to_string(),
        "-o".into(),
        "IdentitiesOnly=yes".into(),
        "-o".into(),
        "ServerAliveInterval=30".into(),
        "-p".into(),
        target.port.to_string(),
        format!("{}@{}", target.user, target.host),
    ]
}

/// Shell-quoted command line, for opening the same session in Terminal.app.
pub fn ssh_command_line(target: &SshTarget, key_path: &Path) -> String {
    let quote = |s: &str| format!("'{}'", s.replace('\'', r"'\''"));
    std::iter::once("ssh".to_string())
        .chain(ssh_args(target, key_path).iter().map(|a| quote(a)))
        .collect::<Vec<_>>()
        .join(" ")
}

#[derive(Debug, Clone, Serialize)]
pub struct ExitInfo {
    pub code: Option<u32>,
}

struct Session {
    writer: Box<dyn Write + Send>,
    master: Box<dyn MasterPty + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

#[derive(Default, Clone)]
pub struct Terminals {
    sessions: Arc<Mutex<HashMap<u32, Session>>>,
    next_id: Arc<AtomicU32>,
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 }
}

impl Terminals {
    pub fn open(
        &self,
        target: &SshTarget,
        key_path: &Path,
        cols: u16,
        rows: u16,
        on_data: Channel<InvokeResponseBody>,
        on_exit: Channel<ExitInfo>,
    ) -> Result<u32, String> {
        let mut cmd = CommandBuilder::new("/usr/bin/ssh");
        cmd.args(ssh_args(target, key_path));
        self.spawn(cmd, cols, rows, on_data, on_exit)
    }

    /// Run any command in a new PTY session and stream its output.
    fn spawn(
        &self,
        mut cmd: CommandBuilder,
        cols: u16,
        rows: u16,
        on_data: Channel<InvokeResponseBody>,
        on_exit: Channel<ExitInfo>,
    ) -> Result<u32, String> {
        let pair = native_pty_system()
            .openpty(size(cols, rows))
            .map_err(|e| format!("Could not open a terminal: {e}"))?;
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        if std::env::var_os("LANG").is_none() {
            cmd.env("LANG", "en_US.UTF-8");
        }

        let mut child = pair.slave.spawn_command(cmd).map_err(|e| format!("Could not start ssh: {e}"))?;
        // The child owns the slave side now; dropping ours lets EOF reach the reader on exit.
        drop(pair.slave);

        let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
        let writer = pair.master.take_writer().map_err(|e| e.to_string())?;
        let killer = child.clone_killer();

        let id = self.next_id.fetch_add(1, Ordering::Relaxed) + 1;
        self.sessions.lock().unwrap().insert(id, Session { writer, master: pair.master, killer });

        let sessions = self.sessions.clone();
        std::thread::spawn(move || {
            let mut buf = [0u8; 16 * 1024];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        if on_data.send(InvokeResponseBody::Raw(buf[..n].to_vec())).is_err() {
                            break; // the webview went away
                        }
                    }
                }
            }
            let code = child.wait().ok().map(|s| s.exit_code());
            sessions.lock().unwrap().remove(&id);
            let _ = on_exit.send(ExitInfo { code });
        });

        Ok(id)
    }

    pub fn write(&self, id: u32, data: &str) -> Result<(), String> {
        let mut sessions = self.sessions.lock().unwrap();
        let s = sessions.get_mut(&id).ok_or("This terminal session has ended.")?;
        s.writer.write_all(data.as_bytes()).and_then(|_| s.writer.flush()).map_err(|e| e.to_string())
    }

    pub fn resize(&self, id: u32, cols: u16, rows: u16) -> Result<(), String> {
        let sessions = self.sessions.lock().unwrap();
        match sessions.get(&id) {
            Some(s) => s.master.resize(size(cols, rows)).map_err(|e| e.to_string()),
            None => Ok(()),
        }
    }

    pub fn close(&self, id: u32) {
        if let Some(mut s) = self.sessions.lock().unwrap().remove(&id) {
            let _ = s.killer.kill();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn target() -> SshTarget {
        SshTarget { host: "203.0.113.5".parse().unwrap(), port: 2222, user: "forge".into() }
    }

    #[test]
    fn builds_ssh_args() {
        let args = ssh_args(&target(), &PathBuf::from("/k/key"));
        assert_eq!(args.last().unwrap(), "forge@203.0.113.5");
        assert!(args.windows(2).any(|w| w == ["-p", "2222"]));
        assert!(args.windows(2).any(|w| w == ["-o", "IdentitiesOnly=yes"]));
    }

    #[test]
    fn quotes_command_line_paths_with_spaces() {
        let line = ssh_command_line(&target(), &PathBuf::from("/Users/a/Library/Application Support/k"));
        assert!(line.starts_with("ssh '-i' '/Users/a/Library/Application Support/k'"), "{line}");
    }

    /// Collects a session's output and exit code through real Tauri channels.
    fn channels() -> (Channel<InvokeResponseBody>, Channel<ExitInfo>, Arc<Mutex<Vec<u8>>>, std::sync::mpsc::Receiver<Option<u32>>) {
        let out = Arc::new(Mutex::new(Vec::new()));
        let sink = out.clone();
        let on_data = Channel::new(move |body| {
            if let InvokeResponseBody::Raw(bytes) = body {
                sink.lock().unwrap().extend(bytes);
            }
            Ok(())
        });
        let (tx, rx) = std::sync::mpsc::channel();
        let tx = Mutex::new(tx);
        let on_exit = Channel::new(move |body| {
            let code = match body {
                InvokeResponseBody::Json(j) => serde_json::from_str::<serde_json::Value>(&j).ok().and_then(|v| v["code"].as_u64()).map(|c| c as u32),
                _ => None,
            };
            tx.lock().unwrap().send(code).ok();
            Ok(())
        });
        (on_data, on_exit, out, rx)
    }

    #[test]
    fn streams_pty_io_and_reports_exit() {
        let terms = Terminals::default();
        let (on_data, on_exit, out, exited) = channels();
        let mut cmd = CommandBuilder::new("/bin/sh");
        cmd.args(["-c", "stty size; read line; echo \"got:$line\"; exit 3"]);
        let id = terms.spawn(cmd, 100, 30, on_data, on_exit).unwrap();

        terms.write(id, "hello\n").unwrap();
        let code = exited.recv_timeout(std::time::Duration::from_secs(5)).expect("session should exit");
        let text = String::from_utf8_lossy(&out.lock().unwrap()).to_string();
        assert!(text.contains("30 100"), "pty size not applied: {text:?}");
        assert!(text.contains("got:hello"), "{text:?}");
        assert_eq!(code, Some(3));
        assert!(terms.write(id, "x").is_err(), "ended sessions are removed");
    }

    #[test]
    fn close_kills_the_session() {
        let terms = Terminals::default();
        let (on_data, on_exit, _out, exited) = channels();
        let mut cmd = CommandBuilder::new("/bin/sleep");
        cmd.arg("30");
        let id = terms.spawn(cmd, 80, 24, on_data, on_exit).unwrap();
        terms.resize(id, 120, 40).unwrap();
        terms.close(id);
        exited.recv_timeout(std::time::Duration::from_secs(5)).expect("killed session should report exit");
    }

    #[test]
    fn validates_usernames() {
        for ok in ["forge", "site_user", "app-1", "_svc"] {
            assert!(valid_user(ok), "{ok}");
        }
        for bad in ["", "Forge", "-oProxyCommand=x", "a b", "root;id", &"a".repeat(33)] {
            assert!(!valid_user(bad), "{bad}");
        }
    }
}
