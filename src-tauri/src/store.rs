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
"#, r#"
    -- Local index of servers and sites for ⌘K search. Written whenever lists are
    -- fetched, so search never calls Forge. Names and addresses only.
    CREATE TABLE search_items (
        account_id INTEGER NOT NULL,
        org        TEXT NOT NULL,
        kind       TEXT NOT NULL CHECK (kind IN ('server', 'site')),
        id         TEXT NOT NULL,
        server_id  TEXT NOT NULL,
        name       TEXT NOT NULL,
        detail     TEXT,
        PRIMARY KEY (account_id, org, kind, id)
    );
    CREATE INDEX search_items_name ON search_items (name COLLATE NOCASE);
"#];

/// One row of the search index.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SearchItem {
    pub account_id: i64,
    pub org: String,
    pub kind: String,
    pub id: String,
    pub server_id: String,
    pub name: String,
    pub detail: Option<String>,
}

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
        self.conn.execute("DELETE FROM search_items WHERE account_id = ?1", [id])?;
        self.conn.execute("DELETE FROM accounts WHERE id = ?1", [id])?;
        Ok(())
    }

    /// Replace the indexed items of one kind in a scope: an org's servers
    /// (`server_id = None`), one server's sites, or all of an org's sites.
    pub fn replace_index(
        &mut self,
        account_id: i64,
        org: &str,
        kind: &str,
        server_id: Option<&str>,
        items: &[SearchItem],
    ) -> rusqlite::Result<()> {
        let tx = self.conn.transaction()?;
        match server_id {
            Some(sid) => tx.execute(
                "DELETE FROM search_items WHERE account_id = ?1 AND org = ?2 AND kind = ?3 AND server_id = ?4",
                params![account_id, org, kind, sid],
            )?,
            None => tx.execute(
                "DELETE FROM search_items WHERE account_id = ?1 AND org = ?2 AND kind = ?3",
                params![account_id, org, kind],
            )?,
        };
        {
            let mut ins = tx.prepare(
                "INSERT OR REPLACE INTO search_items (account_id, org, kind, id, server_id, name, detail)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            )?;
            for i in items {
                ins.execute(params![i.account_id, i.org, i.kind, i.id, i.server_id, i.name, i.detail])?;
            }
        }
        tx.commit()
    }

    /// Case-insensitive search on name and detail. Every word must match;
    /// names that start with the first word rank first, servers before sites.
    pub fn search(&self, query: &str, limit: i64) -> rusqlite::Result<Vec<SearchItem>> {
        let words: Vec<String> = query
            .split_whitespace()
            .take(5)
            .map(|w| format!("%{}%", w.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_")))
            .collect();
        if words.is_empty() {
            return Ok(vec![]);
        }
        let mut sql = String::from(
            "SELECT account_id, org, kind, id, server_id, name, detail FROM search_items WHERE 1=1",
        );
        for n in 0..words.len() {
            let p = n + 3;
            sql.push_str(&format!(
                " AND (name LIKE ?{p} ESCAPE '\\' OR IFNULL(detail, '') LIKE ?{p} ESCAPE '\\')"
            ));
        }
        sql.push_str(" ORDER BY (name LIKE ?1 ESCAPE '\\') DESC, kind, name COLLATE NOCASE LIMIT ?2");
        let prefix = format!("{}%", &words[0][1..words[0].len() - 1]);
        let mut args: Vec<Box<dyn rusqlite::ToSql>> = vec![Box::new(prefix), Box::new(limit)];
        for w in words {
            args.push(Box::new(w));
        }
        let mut stmt = self.conn.prepare(&sql)?;
        stmt.query_map(rusqlite::params_from_iter(args.iter().map(|b| b.as_ref())), |r| {
            Ok(SearchItem {
                account_id: r.get(0)?,
                org: r.get(1)?,
                kind: r.get(2)?,
                id: r.get(3)?,
                server_id: r.get(4)?,
                name: r.get(5)?,
                detail: r.get(6)?,
            })
        })?
        .collect()
    }

    pub fn index_size(&self) -> rusqlite::Result<i64> {
        self.conn.query_row("SELECT COUNT(*) FROM search_items", [], |r| r.get(0))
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
    use super::{SearchItem, Store};

    fn item(kind: &str, id: &str, server_id: &str, name: &str, detail: &str) -> SearchItem {
        SearchItem {
            account_id: 1,
            org: "acme".into(),
            kind: kind.into(),
            id: id.into(),
            server_id: server_id.into(),
            name: name.into(),
            detail: Some(detail.into()),
        }
    }

    #[test]
    fn search_index() {
        let mut s = Store::in_memory().unwrap();
        let a = s.insert_account("Acme", "#f00", "u1", None, None).unwrap();
        assert_eq!(a.id, 1);
        s.replace_index(1, "acme", "server", None, &[item("server", "7", "7", "web-prod", "203.0.113.7")]).unwrap();
        s.replace_index(
            1,
            "acme",
            "site",
            Some("7"),
            &[item("site", "70", "7", "shop.example.com", ""), item("site", "71", "7", "api.example.com", "")],
        )
        .unwrap();

        fn names_in(s: &Store, q: &str) -> Vec<String> {
            s.search(q, 10).unwrap().into_iter().map(|i| i.name).collect()
        }
        let names = |q: &str| names_in(&s, q);
        assert_eq!(names("example"), ["api.example.com", "shop.example.com"]);
        assert_eq!(names("SHOP ex"), ["shop.example.com"]);
        assert_eq!(names("203.0.113"), ["web-prod"]);
        assert!(names("%").is_empty(), "LIKE wildcards are escaped");
        assert!(names("  ").is_empty());

        // Re-indexing a server's sites drops sites that are gone.
        s.replace_index(1, "acme", "site", Some("7"), &[item("site", "71", "7", "api.example.com", "")]).unwrap();
        assert_eq!(names_in(&s, "example"), ["api.example.com"]);

        s.delete_account(1).unwrap();
        assert_eq!(s.index_size().unwrap(), 0);
    }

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
