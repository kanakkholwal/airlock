//! Airlock's agent harness core, shared by the desktop app and, later, a Rust Worker.
//! Rules and schemas come from `packages/catalog/harness/*.json`, the same files `apps/cloud` reads.

pub mod activity;
pub mod evals;
pub mod events;
pub mod mcp;
pub mod permissions;
pub mod plugins;
pub mod schema;
pub mod store;
pub mod tools;
pub mod usage;
pub mod web;

#[cfg(feature = "sqlite")]
pub mod sqlite;
