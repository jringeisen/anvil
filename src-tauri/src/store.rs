//! Local SQLite store for account metadata (never tokens; those live in the Keychain).

use std::path::Path;

use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: i64,
    pub label: String,
    pub color: String,
    pub forge_user_id: String,
    pub forge_user_name: Option<String>,
    pub forge_user_email: Option<String>,
    pub created_at: i64,
}

pub struct Store {
    conn: Connection,
}

const MIGRATIONS: &[&str] = &[r#"
    CREATE TABLE accounts (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        label            TEXT NOT NULL,
        color            TEXT NOT NULL,
        forge_user_id    TEXT NOT NULL,
        forge_user_name  TEXT,
        forge_user_email TEXT,
        created_at       INTEGER NOT NULL DEFAULT (unixepoch())
    );
"#];

impl Store {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        Self::init(Connection::open(path)?)
    }

    #[cfg(test)]
    pub fn in_memory() -> rusqlite::Result<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(conn: Connection) -> rusqlite::Result<Self> {
        conn.pragma_update(None, "journal_mode", "WAL")?;
        let version: i64 = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
        for (i, sql) in MIGRATIONS.iter().enumerate().skip(version as usize) {
            conn.execute_batch(sql)?;
            conn.pragma_update(None, "user_version", (i + 1) as i64)?;
        }
        Ok(Self { conn })
    }

    pub fn accounts(&self) -> rusqlite::Result<Vec<Account>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, label, color, forge_user_id, forge_user_name, forge_user_email, created_at
             FROM accounts ORDER BY label COLLATE NOCASE",
        )?;
        stmt.query_map([], row_to_account)?.collect()
    }

    pub fn account(&self, id: i64) -> rusqlite::Result<Account> {
        self.conn.query_row(
            "SELECT id, label, color, forge_user_id, forge_user_name, forge_user_email, created_at
             FROM accounts WHERE id = ?1",
            [id],
            row_to_account,
        )
    }

    pub fn insert_account(
        &self,
        label: &str,
        color: &str,
        forge_user_id: &str,
        name: Option<&str>,
        email: Option<&str>,
    ) -> rusqlite::Result<Account> {
        self.conn.execute(
            "INSERT INTO accounts (label, color, forge_user_id, forge_user_name, forge_user_email)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![label, color, forge_user_id, name, email],
        )?;
        self.account(self.conn.last_insert_rowid())
    }

    pub fn update_account(&self, id: i64, label: &str, color: &str) -> rusqlite::Result<Account> {
        self.conn
            .execute("UPDATE accounts SET label = ?2, color = ?3 WHERE id = ?1", params![id, label, color])?;
        self.account(id)
    }

    pub fn delete_account(&self, id: i64) -> rusqlite::Result<()> {
        self.conn.execute("DELETE FROM accounts WHERE id = ?1", [id])?;
        Ok(())
    }
}

fn row_to_account(r: &rusqlite::Row<'_>) -> rusqlite::Result<Account> {
    Ok(Account {
        id: r.get(0)?,
        label: r.get(1)?,
        color: r.get(2)?,
        forge_user_id: r.get(3)?,
        forge_user_name: r.get(4)?,
        forge_user_email: r.get(5)?,
        created_at: r.get(6)?,
    })
}

#[cfg(test)]
mod tests {
    use super::Store;

    #[test]
    fn account_crud() {
        let s = Store::in_memory().unwrap();
        let a = s.insert_account("Zeta Co", "#f00", "u1", Some("J"), None).unwrap();
        s.insert_account("acme", "#0f0", "u2", None, None).unwrap();
        let labels: Vec<_> = s.accounts().unwrap().into_iter().map(|a| a.label).collect();
        assert_eq!(labels, ["acme", "Zeta Co"]);
        assert_eq!(s.update_account(a.id, "Zeta", "#00f").unwrap().color, "#00f");
        s.delete_account(a.id).unwrap();
        assert_eq!(s.accounts().unwrap().len(), 1);
    }
}
