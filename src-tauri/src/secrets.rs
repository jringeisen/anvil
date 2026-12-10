//! macOS Keychain storage for Forge API tokens (and later the app SSH key).

use keyring::Entry;

const SERVICE: &str = "dev.anvil.app";

fn entry(name: &str) -> Result<Entry, String> {
    Entry::new(SERVICE, name).map_err(|e| format!("Keychain unavailable: {e}"))
}

pub fn token_key(account_id: i64) -> String {
    format!("forge-token-{account_id}")
}

pub fn set(name: &str, secret: &str) -> Result<(), String> {
    entry(name)?.set_password(secret).map_err(|e| format!("Could not save to Keychain: {e}"))
}

pub fn get(name: &str) -> Result<String, String> {
    entry(name)?.get_password().map_err(|e| format!("Could not read from Keychain: {e}"))
}

pub fn delete(name: &str) -> Result<(), String> {
    match entry(name)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Could not remove from Keychain: {e}")),
    }
}
