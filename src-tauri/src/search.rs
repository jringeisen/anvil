//! ⌘K search over a local index of servers and sites. The index is filled as a
//! side effect of normal browsing and by an explicit rebuild; searching never
//! calls Forge, so it is instant and costs no rate-limit budget.

use serde::Serialize;
use serde_json::Value;
use tauri::State;

use crate::commands::{AppState, CmdResult, forge, seg};
use crate::forge::models::{Org, Server, Site};
use crate::store::SearchItem;

pub(crate) fn server_items(account_id: i64, org: &str, servers: &[Server]) -> Vec<SearchItem> {
    servers
        .iter()
        .map(|s| SearchItem {
            account_id,
            org: org.to_string(),
            kind: "server".into(),
            id: s.id.clone(),
            server_id: s.id.clone(),
            name: s.attributes.name.clone().unwrap_or_else(|| s.id.clone()),
            detail: s.attributes.ip_address.clone(),
        })
        .collect()
}

/// The server a site belongs to, from its JSON:API relationship.
fn site_server(site: &Site) -> Option<String> {
    let id = site.relationships.as_ref()?.pointer("/server/data/id")?;
    match id {
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

pub(crate) fn site_items(account_id: i64, org: &str, server_id: Option<&str>, sites: &[Site]) -> Vec<SearchItem> {
    sites
        .iter()
        .filter_map(|s| {
            let server_id = server_id.map(str::to_string).or_else(|| site_server(s))?;
            Some(SearchItem {
                account_id,
                org: org.to_string(),
                kind: "site".into(),
                id: s.id.clone(),
                server_id,
                name: s.attributes.name.clone().unwrap_or_else(|| s.id.clone()),
                detail: s.attributes.extra.get("url").and_then(Value::as_str).map(str::to_string),
            })
        })
        .collect()
}

/// Index writes are best-effort: a failure must never break the page that fetched the data.
pub(crate) fn index(state: &AppState, account_id: i64, org: &str, kind: &str, server_id: Option<&str>, items: &[SearchItem]) {
    if let Err(e) = state.store.lock().unwrap().replace_index(account_id, org, kind, server_id, items) {
        eprintln!("[anvil] search index write failed: {e}");
    }
}

#[tauri::command]
pub fn search(state: State<'_, AppState>, query: String) -> CmdResult<Vec<SearchItem>> {
    state.store.lock().unwrap().search(&query, 30).map_err(|e| e.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexReport {
    pub items: i64,
    pub errors: Vec<String>,
}

/// Re-index every account: orgs, then each org's servers and sites. That's
/// 1 + 2 requests per org (more for big lists), well inside the rate limit.
#[tauri::command]
pub async fn rebuild_search_index(state: State<'_, AppState>) -> CmdResult<IndexReport> {
    let accounts = state.store.lock().unwrap().accounts().map_err(|e| e.to_string())?;
    let mut errors = Vec::new();
    for account in accounts {
        let client = match state.client(account.id) {
            Ok(c) => c,
            Err(e) => {
                errors.push(format!("{}: {e}", account.label));
                continue;
            }
        };
        let orgs: Vec<Org> = match client.get_all("orgs").await {
            Ok(o) => o,
            Err(e) => {
                errors.push(format!("{}: {}", account.label, forge(e)));
                continue;
            }
        };
        for org in orgs {
            let Some(slug) = org.attributes.slug.clone() else { continue };
            let Ok(base) = seg(&slug).map(|s| format!("orgs/{s}")) else { continue };
            match client.get_all::<Server>(&format!("{base}/servers")).await {
                Ok(servers) => index(&state, account.id, &slug, "server", None, &server_items(account.id, &slug, &servers)),
                Err(e) => errors.push(format!("{} / {slug} servers: {}", account.label, forge(e))),
            }
            match client.get_all_query::<Site>(&format!("{base}/sites"), &[("include", "server".into())]).await {
                Ok(sites) => {
                    let items = site_items(account.id, &slug, None, &sites);
                    // If Forge didn't say which server each site is on, keep the
                    // existing site index rather than replacing it with nothing.
                    if items.is_empty() && !sites.is_empty() {
                        errors.push(format!("{} / {slug} sites: Forge didn't include each site's server; sites kept from browsing", account.label));
                    } else {
                        index(&state, account.id, &slug, "site", None, &items);
                    }
                }
                Err(e) => errors.push(format!("{} / {slug} sites: {}", account.label, forge(e))),
            }
        }
    }
    let items = state.store.lock().unwrap().index_size().map_err(|e| e.to_string())?;
    Ok(IndexReport { items, errors })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn site_server_from_relationship() {
        let site: Site = serde_json::from_value(json!({
            "id": 70, "type": "sites",
            "attributes": {"name": "shop.example.com", "url": "https://shop.example.com"},
            "relationships": {"server": {"data": {"type": "servers", "id": "7"}}}
        }))
        .unwrap();
        let items = site_items(1, "acme", None, &[site]);
        assert_eq!(items[0].server_id, "7");
        assert_eq!(items[0].id, "70");
        assert_eq!(items[0].detail.as_deref(), Some("https://shop.example.com"));

        let orphan: Site = serde_json::from_value(json!({"id": "71", "attributes": {"name": "x"}})).unwrap();
        assert!(site_items(1, "acme", None, &[orphan]).is_empty(), "sites without a known server are skipped");
    }
}
