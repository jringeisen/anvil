use std::sync::Arc;

use serde_json::json;
use wiremock::matchers::{header, method, path, query_param, query_param_is_missing};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::models::{Org, Server};
use super::{Client, ForgeError, RateLimiter};

fn client(server: &MockServer) -> Client {
    Client::with_base_url(format!("{}/api", server.uri()), "tok", Arc::new(RateLimiter::new()))
}

#[tokio::test]
async fn sends_bearer_token_and_decodes_resource() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/api/orgs/acme"))
        .and(header("authorization", "Bearer tok"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "data": {"id": 7, "type": "organizations", "attributes": {"name": "Acme", "slug": "acme", "plan": "pro"}}
        })))
        .mount(&server)
        .await;

    let org: Org = client(&server).get("orgs/acme").await.unwrap();
    assert_eq!(org.id, "7");
    assert_eq!(org.attributes.slug.as_deref(), Some("acme"));
    assert_eq!(org.attributes.extra["plan"], "pro");
}

#[tokio::test]
async fn follows_cursor_pagination() {
    let server = MockServer::start().await;
    let srv = |id: u32| json!({"id": id, "type": "servers", "attributes": {"name": format!("s{id}")}});
    Mock::given(method("GET"))
        .and(path("/api/orgs/acme/servers"))
        .and(query_param_is_missing("page[cursor]"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "data": [srv(1), srv(2)], "meta": {"next_cursor": "abc"}
        })))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/api/orgs/acme/servers"))
        .and(query_param("page[cursor]", "abc"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "data": [srv(3)], "meta": {"next_cursor": null}
        })))
        .mount(&server)
        .await;

    let servers: Vec<Server> = client(&server).get_all("orgs/acme/servers").await.unwrap();
    let names: Vec<_> = servers.iter().map(|s| s.attributes.name.clone().unwrap()).collect();
    assert_eq!(names, ["s1", "s2", "s3"]);
}

#[tokio::test]
async fn retries_after_429_and_tracks_remaining() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/api/user"))
        .respond_with(ResponseTemplate::new(429).insert_header("retry-after", "1"))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/api/user"))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header("x-ratelimit-remaining", "41")
                .set_body_json(json!({"data": {"id": "1", "type": "users", "attributes": {"name": "J"}}})),
        )
        .mount(&server)
        .await;

    let limiter = Arc::new(RateLimiter::new());
    let c = Client::with_base_url(format!("{}/api", server.uri()), "tok", limiter.clone());
    let user: super::models::User = c.get("user").await.unwrap();
    assert_eq!(user.attributes.name.as_deref(), Some("J"));
    assert_eq!(limiter.remaining(), Some(41));
}

#[tokio::test]
async fn maps_error_statuses() {
    let server = MockServer::start().await;
    Mock::given(path("/api/a"))
        .respond_with(ResponseTemplate::new(401))
        .mount(&server)
        .await;
    Mock::given(path("/api/b"))
        .respond_with(ResponseTemplate::new(403).set_body_json(json!({"message": "Missing scope server:view"})))
        .mount(&server)
        .await;

    let c = client(&server);
    assert!(matches!(c.get::<serde_json::Value>("a").await, Err(ForgeError::Unauthorized)));
    match c.get::<serde_json::Value>("b").await {
        Err(ForgeError::Forbidden(msg)) => assert_eq!(msg, "Missing scope server:view"),
        other => panic!("unexpected: {other:?}"),
    }
}
