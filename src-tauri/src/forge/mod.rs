//! Minimal client for the organization-scoped Laravel Forge API
//! (`https://forge.laravel.com/api/`). All Forge HTTP traffic goes through
//! here so the API token never leaves the Rust side of the app.

pub mod models;
mod rate_limit;

use std::sync::Arc;
use std::time::Duration;

use reqwest::{Method, StatusCode};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

pub use rate_limit::RateLimiter;

pub const DEFAULT_BASE_URL: &str = "https://forge.laravel.com/api/";
const MAX_RETRIES: usize = 3;
const PAGE_SIZE: u32 = 100;

#[derive(Debug, thiserror::Error)]
pub enum ForgeError {
    #[error("Forge rejected the API token (401). Check the token or create a new one.")]
    Unauthorized,
    #[error("The token is missing a required permission (403): {0}")]
    Forbidden(String),
    #[error("Not found (404): {0}")]
    NotFound(String),
    #[error("Validation failed (422): {0}")]
    Validation(String),
    #[error("Rate limited by Forge; try again shortly")]
    RateLimited,
    #[error("Forge returned HTTP {status}: {body}")]
    Http { status: u16, body: String },
    #[error("Network error: {0}")]
    Network(#[from] reqwest::Error),
    #[error("Unexpected response shape: {0}")]
    Decode(String),
}

/// A JSON:API style resource: `{ "id": ..., "type": ..., "attributes": {...} }`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Resource<A> {
    #[serde(deserialize_with = "id_as_string")]
    pub id: String,
    #[serde(rename = "type", default)]
    pub kind: String,
    pub attributes: A,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub relationships: Option<Value>,
}

#[derive(Debug, Deserialize)]
struct Document<T> {
    data: T,
    #[serde(default)]
    meta: Option<PageMeta>,
}

#[derive(Debug, Default, Deserialize)]
struct PageMeta {
    #[serde(default)]
    next_cursor: Option<String>,
}

/// Raw response used by the dev API explorer.
#[derive(Debug, Serialize)]
pub struct RawResponse {
    pub status: u16,
    pub rate_limit_remaining: Option<u32>,
    pub body: Value,
}

/// Forge ids may arrive as numbers or strings; normalise to strings.
fn id_as_string<'de, D: Deserializer<'de>>(d: D) -> Result<String, D::Error> {
    match Value::deserialize(d)? {
        Value::String(s) => Ok(s),
        Value::Number(n) => Ok(n.to_string()),
        other => Err(serde::de::Error::custom(format!("invalid id: {other}"))),
    }
}

#[derive(Clone)]
pub struct Client {
    http: reqwest::Client,
    base_url: String,
    token: String,
    limiter: Arc<RateLimiter>,
}

impl Client {
    pub fn new(token: impl Into<String>, limiter: Arc<RateLimiter>) -> Self {
        Self::with_base_url(DEFAULT_BASE_URL, token, limiter)
    }

    pub fn with_base_url(
        base_url: impl Into<String>,
        token: impl Into<String>,
        limiter: Arc<RateLimiter>,
    ) -> Self {
        let mut base_url = base_url.into();
        if !base_url.ends_with('/') {
            base_url.push('/');
        }
        let http = reqwest::Client::builder()
            .user_agent(concat!("Anvil/", env!("CARGO_PKG_VERSION")))
            .timeout(Duration::from_secs(30))
            .build()
            .expect("reqwest client");
        Self { http, base_url, token: token.into(), limiter }
    }

    fn url(&self, path: &str) -> String {
        format!("{}{}", self.base_url, path.trim_start_matches('/'))
    }

    /// Sends a request, honouring the shared rate limiter and retrying on 429.
    async fn send(
        &self,
        method: Method,
        path: &str,
        query: &[(&str, String)],
        body: Option<&Value>,
    ) -> Result<(StatusCode, Option<u32>, String), ForgeError> {
        let mut attempt = 0;
        loop {
            self.limiter.acquire().await;
            let mut req = self
                .http
                .request(method.clone(), self.url(path))
                .bearer_auth(&self.token)
                .header("Accept", "application/json")
                .query(query);
            if let Some(b) = body {
                req = req.json(b);
            }
            let res = req.send().await?;
            let status = res.status();
            let headers = res.headers().clone();
            self.limiter.observe(&headers);
            let remaining = rate_limit::header_u64(&headers, "x-ratelimit-remaining").map(|v| v as u32);
            let text = res.text().await?;

            if status == StatusCode::TOO_MANY_REQUESTS {
                attempt += 1;
                if attempt > MAX_RETRIES {
                    return Err(ForgeError::RateLimited);
                }
                self.limiter.backoff(&headers).await;
                continue;
            }
            return Ok((status, remaining, text));
        }
    }

    fn check(status: StatusCode, text: String) -> Result<String, ForgeError> {
        let summary = || error_message(&text);
        match status.as_u16() {
            200..=299 => Ok(text),
            401 => Err(ForgeError::Unauthorized),
            403 => Err(ForgeError::Forbidden(summary())),
            404 => Err(ForgeError::NotFound(summary())),
            422 => Err(ForgeError::Validation(summary())),
            s => Err(ForgeError::Http { status: s, body: summary() }),
        }
    }

    /// GET a single document and decode its `data` member.
    pub async fn get<T: DeserializeOwned>(&self, path: &str) -> Result<T, ForgeError> {
        self.get_query(path, &[]).await
    }

    /// GET a single document (or one page of a collection) with query parameters.
    pub async fn get_query<T: DeserializeOwned>(&self, path: &str, query: &[(&str, String)]) -> Result<T, ForgeError> {
        let (status, _, text) = self.send(Method::GET, path, query, None).await?;
        let text = Self::check(status, text)?;
        let doc: Document<T> =
            serde_json::from_str(&text).map_err(|e| ForgeError::Decode(format!("{path}: {e}")))?;
        Ok(doc.data)
    }

    /// GET every page of a cursor-paginated collection.
    pub async fn get_all<T: DeserializeOwned>(&self, path: &str) -> Result<Vec<T>, ForgeError> {
        self.get_all_query(path, &[]).await
    }

    /// Every page of a list, with extra query parameters (e.g. `include`).
    pub async fn get_all_query<T: DeserializeOwned>(
        &self,
        path: &str,
        extra: &[(&str, String)],
    ) -> Result<Vec<T>, ForgeError> {
        let mut out = Vec::new();
        let mut cursor: Option<String> = None;
        loop {
            let mut query = vec![("page[size]", PAGE_SIZE.to_string())];
            query.extend(extra.iter().cloned());
            if let Some(c) = &cursor {
                query.push(("page[cursor]", c.clone()));
            }
            let (status, _, text) = self.send(Method::GET, path, &query, None).await?;
            let text = Self::check(status, text)?;
            let doc: Document<Vec<T>> = serde_json::from_str(&text)
                .map_err(|e| ForgeError::Decode(format!("{path}: {e}")))?;
            out.extend(doc.data);
            cursor = doc.meta.and_then(|m| m.next_cursor).filter(|c| !c.is_empty());
            if cursor.is_none() {
                return Ok(out);
            }
        }
    }

    /// Send a mutating request; returns the decoded JSON body (or `Null` for 204).
    pub async fn write(&self, method: Method, path: &str, body: Option<&Value>) -> Result<Value, ForgeError> {
        let (status, _, text) = self.send(method, path, &[], body).await?;
        let text = Self::check(status, text)?;
        if text.trim().is_empty() {
            return Ok(Value::Null);
        }
        serde_json::from_str(&text).map_err(|e| ForgeError::Decode(e.to_string()))
    }

    /// Unchecked request for the dev API explorer: never errors on HTTP status.
    pub async fn raw(&self, method: Method, path: &str, body: Option<&Value>) -> Result<RawResponse, ForgeError> {
        let (status, remaining, text) = self.send(method, path, &[], body).await?;
        let body = serde_json::from_str(&text).unwrap_or(Value::String(text));
        Ok(RawResponse { status: status.as_u16(), rate_limit_remaining: remaining, body })
    }
}

/// Pull a human-readable message out of a Forge error body.
fn error_message(text: &str) -> String {
    let Ok(v) = serde_json::from_str::<Value>(text) else {
        return text.chars().take(300).collect();
    };
    if let Some(m) = v.get("message").and_then(Value::as_str) {
        return m.to_string();
    }
    if let Some(errs) = v.get("errors").and_then(Value::as_array) {
        let parts: Vec<String> = errs
            .iter()
            .filter_map(|e| e.get("detail").or_else(|| e.get("title")).and_then(Value::as_str))
            .map(str::to_string)
            .collect();
        if !parts.is_empty() {
            return parts.join("; ");
        }
    }
    text.chars().take(300).collect()
}

#[cfg(test)]
mod tests;
