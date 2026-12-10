//! Anvil's own SSH identity: one ed25519 key, created on first use.
//! The private key's source of truth is the macOS Keychain; it is also written
//! to a 0600 file because the system `ssh` binary needs a key file.

use std::fs;
use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
use std::path::{Path, PathBuf};

use serde::Serialize;
use ssh_key::getrandom::SysRng;
use ssh_key::rand_core::UnwrapErr;
use ssh_key::{Algorithm, HashAlg, LineEnding, PrivateKey};

use crate::secrets;

const KEYCHAIN_NAME: &str = "anvil-ssh-private-key";
const KEY_FILE: &str = "anvil_ed25519";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Identity {
    /// OpenSSH public key line, e.g. `ssh-ed25519 AAAA... anvil`.
    pub public_key: String,
    /// `SHA256:...`
    pub fingerprint: String,
    /// Name used when registering the key in Forge; also how we recognise it later.
    pub key_name: String,
    #[serde(skip)]
    pub key_path: PathBuf,
}

/// Forge's key list doesn't return key material, so the name carries a
/// fingerprint prefix that identifies this particular key.
fn key_name(fingerprint: &str) -> String {
    let short: String = fingerprint
        .trim_start_matches("SHA256:")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(8)
        .collect();
    format!("Anvil {short}")
}

fn generate() -> Result<PrivateKey, String> {
    let mut key = PrivateKey::random(&mut UnwrapErr(SysRng), Algorithm::Ed25519)
        .map_err(|e| format!("Could not generate an SSH key: {e}"))?;
    key.set_comment("anvil");
    Ok(key)
}

/// Write the private key file with owner-only permissions, inside an owner-only directory.
fn write_key_file(dir: &Path, pem: &str) -> Result<PathBuf, String> {
    let ssh_dir = dir.join("ssh");
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(&ssh_dir)
        .map_err(|e| format!("Could not create {}: {e}", ssh_dir.display()))?;
    fs::set_permissions(&ssh_dir, fs::Permissions::from_mode(0o700)).map_err(|e| e.to_string())?;

    let path = ssh_dir.join(KEY_FILE);
    if fs::read_to_string(&path).ok().as_deref() != Some(pem) {
        // Create with 0600 before writing the secret.
        let _ = fs::remove_file(&path);
        let file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .map_err(|e| format!("Could not write SSH key file: {e}"))?;
        file.set_permissions(fs::Permissions::from_mode(0o600)).map_err(|e| e.to_string())?;
        use std::io::Write;
        (&file).write_all(pem.as_bytes()).map_err(|e| e.to_string())?;
    }
    Ok(path)
}

fn identity_from(key: &PrivateKey, key_path: PathBuf) -> Result<Identity, String> {
    let fingerprint = key.fingerprint(HashAlg::Sha256).to_string();
    Ok(Identity {
        public_key: key.public_key().to_openssh().map_err(|e| e.to_string())?,
        key_name: key_name(&fingerprint),
        fingerprint,
        key_path,
    })
}

/// Load Anvil's key from the Keychain, creating it the first time.
pub fn load_or_create(app_dir: &Path) -> Result<Identity, String> {
    let key = match secrets::get(KEYCHAIN_NAME) {
        Ok(pem) => PrivateKey::from_openssh(pem.as_bytes()).map_err(|e| format!("Stored SSH key is unreadable: {e}"))?,
        Err(_) => {
            let key = generate()?;
            let pem = key.to_openssh(LineEnding::LF).map_err(|e| e.to_string())?;
            secrets::set(KEYCHAIN_NAME, &pem)?;
            key
        }
    };
    let pem = key.to_openssh(LineEnding::LF).map_err(|e| e.to_string())?;
    let path = write_key_file(app_dir, &pem)?;
    identity_from(&key, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn key_name_uses_fingerprint_prefix() {
        assert_eq!(key_name("SHA256:ab+c/D1234567890xyz"), "Anvil abcD1234");
    }

    #[test]
    fn writes_private_key_owner_only() {
        let dir = std::env::temp_dir().join(format!("anvil-test-{}", std::process::id()));
        let key = generate().unwrap();
        let pem = key.to_openssh(LineEnding::LF).unwrap();
        let path = write_key_file(&dir, &pem).unwrap();

        let mode = fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
        let dir_mode = fs::metadata(dir.join("ssh")).unwrap().permissions().mode() & 0o777;
        assert_eq!(dir_mode, 0o700);

        // The system OpenSSH must accept the key file and derive the same public key.
        let out = std::process::Command::new("/usr/bin/ssh-keygen").arg("-y").arg("-f").arg(&path).output().unwrap();
        assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
        let derived = String::from_utf8(out.stdout).unwrap();

        let id = identity_from(&key, path).unwrap();
        assert_eq!(derived.split_whitespace().nth(1), id.public_key.split_whitespace().nth(1));
        assert!(id.public_key.starts_with("ssh-ed25519 "));
        assert!(id.key_name.starts_with("Anvil "));
        fs::remove_dir_all(dir).unwrap();
    }
}
