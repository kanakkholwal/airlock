// Vendored from github.com/aaif-goose/goose (crates/oi-kit-agent, commit 8c075f5), Apache-2.0. See crates/vendor/UPSTREAM.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct Container {
    /// The Docker container ID
    id: String,
}

impl Container {
    pub fn new(id: impl Into<String>) -> Self {
        Self { id: id.into() }
    }

    pub fn id(&self) -> &str {
        &self.id
    }
}
