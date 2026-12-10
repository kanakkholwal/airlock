//! Airlock's agent harness core, shared by the desktop app and, later, a Rust Worker.
//! Rules and schemas come from `packages/catalog/harness/*.json`, the same files `apps/cloud` reads.

pub mod events;
pub mod permissions;
pub mod store;

#[cfg(feature = "sqlite")]
pub mod sqlite;
