//! Typed attribute models. Field names follow the forge-sdk 4.x; every field
//! is optional and unknown fields are kept in `extra` until the live API shape
//! is verified (see docs/forge-api-notes.md).

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::Resource;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UserAttrs {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct OrgAttrs {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub slug: Option<String>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ServerAttrs {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub ip_address: Option<String>,
    #[serde(default)]
    pub provider: Option<String>,
    #[serde(default)]
    pub php_version: Option<String>,
    #[serde(default)]
    pub ssh_port: Option<u16>,
    #[serde(default)]
    pub region: Option<String>,
    #[serde(default)]
    pub ubuntu_version: Option<String>,
    /// e.g. "app", "worker"
    #[serde(default, rename = "type")]
    pub server_type: Option<String>,
    #[serde(default)]
    pub database_type: Option<String>,
    #[serde(default)]
    pub connection_status: Option<String>,
    #[serde(default)]
    pub is_ready: Option<bool>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SiteAttrs {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

pub type User = Resource<UserAttrs>;
pub type Org = Resource<OrgAttrs>;
pub type Server = Resource<ServerAttrs>;
pub type Site = Resource<SiteAttrs>;
