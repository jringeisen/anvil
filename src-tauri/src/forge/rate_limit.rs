//! Header-driven rate limiting. Forge allows 60 requests/minute per user and
//! reports `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset`.
//! One limiter is shared by every client created for the same Forge user.

use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use reqwest::header::HeaderMap;

/// Keep a small reserve so interactive actions are not starved by refreshes.
const RESERVE: u64 = 2;
const DEFAULT_WINDOW: Duration = Duration::from_secs(60);

#[derive(Debug, Default)]
struct State {
    remaining: Option<u64>,
    /// Unix time (seconds) at which the window resets.
    reset_at: Option<u64>,
}

#[derive(Debug, Default)]
pub struct RateLimiter {
    state: Mutex<State>,
}

pub(crate) fn header_u64(headers: &HeaderMap, name: &str) -> Option<u64> {
    headers.get(name)?.to_str().ok()?.trim().parse().ok()
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// `X-RateLimit-Reset` / `Retry-After` may be an epoch timestamp or a delta in seconds.
fn to_epoch(v: u64) -> u64 {
    if v > 1_000_000_000 { v } else { now() + v }
}

impl RateLimiter {
    pub fn new() -> Self {
        Self::default()
    }

    /// How long a caller should wait before sending, given current state.
    fn wait_time(&self) -> Option<Duration> {
        let s = self.state.lock().unwrap();
        match (s.remaining, s.reset_at) {
            (Some(rem), Some(reset)) if rem <= RESERVE => {
                let now = now();
                (reset > now).then(|| Duration::from_secs(reset - now))
            }
            (Some(rem), None) if rem <= RESERVE => Some(DEFAULT_WINDOW),
            _ => None,
        }
    }

    pub async fn acquire(&self) {
        if let Some(wait) = self.wait_time() {
            tokio::time::sleep(wait).await;
            let mut s = self.state.lock().unwrap();
            s.remaining = None;
            s.reset_at = None;
        } else if let Some(rem) = self.state.lock().unwrap().remaining.as_mut() {
            // Optimistically count this request until the response headers arrive.
            *rem = rem.saturating_sub(1);
        }
    }

    pub fn observe(&self, headers: &HeaderMap) {
        let mut s = self.state.lock().unwrap();
        if let Some(rem) = header_u64(headers, "x-ratelimit-remaining") {
            s.remaining = Some(rem);
        }
        if let Some(reset) = header_u64(headers, "x-ratelimit-reset") {
            s.reset_at = Some(to_epoch(reset));
        }
    }

    /// Called after a 429: sleep until the server says we may retry.
    pub async fn backoff(&self, headers: &HeaderMap) {
        let until = header_u64(headers, "retry-after")
            .or_else(|| header_u64(headers, "x-ratelimit-reset"))
            .map(to_epoch);
        let wait = match until {
            Some(t) if t > now() => Duration::from_secs(t - now()),
            Some(_) => Duration::from_secs(1),
            None => Duration::from_secs(5),
        };
        tokio::time::sleep(wait.min(DEFAULT_WINDOW)).await;
        let mut s = self.state.lock().unwrap();
        s.remaining = None;
        s.reset_at = None;
    }

    #[cfg(test)]
    pub(crate) fn remaining(&self) -> Option<u64> {
        self.state.lock().unwrap().remaining
    }
}
