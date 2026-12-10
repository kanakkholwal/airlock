//! Thread storage port. Mirrors `ThreadStore` in `apps/cloud/src/ports.ts`, with the same JSON
//! shapes, so one agent's data reads the same on desktop and in the cloud.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Mutex;

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("storage failed: {0}")]
    Backend(String),
    #[error("stored data is not valid: {0}")]
    Corrupt(#[from] serde_json::Error),
}

pub type Result<T> = std::result::Result<T, StoreError>;

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    pub input: u64,
    pub output: u64,
    pub cached_input: u64,
    pub reasoning: u64,
    pub cost_usd: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Trigger {
    Chat,
    Email,
    Approval,
    Schedule,
    Delegate,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RunStatus {
    Running,
    Done,
    Waiting,
    Failed,
    Budget,
    Turns,
    Cancelled,
    Skipped,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Origin {
    Schedule,
    Email,
}

/// `message` is the provider-neutral chat message (the AI SDK's `ModelMessage` JSON), kept as-is.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredMessage {
    pub id: String,
    pub thread_id: String,
    pub message: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub run_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub usage: Option<Usage>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub origin: Option<Origin>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunRecord {
    pub id: String,
    pub thread_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_run_id: Option<String>,
    pub trigger: Trigger,
    pub model: String,
    pub status: RunStatus,
    /// Includes the helpers it started; a helper's own row holds only its share.
    pub usage: Usage,
    pub started_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ended_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ApprovalStatus {
    Pending,
    Approved,
    Rejected,
    Expired,
    Running,
    Done,
    Failed,
}

/// A tool call the agent may not run until a person decides.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalRecord {
    pub approval_id: String,
    pub tool_call_id: String,
    pub run_id: String,
    pub thread_id: String,
    pub tool: String,
    pub args: Value,
    pub status: ApprovalStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output: Option<String>,
}

/// Thread state for one agent. Synchronous because both SQLite backends (rusqlite, Durable Object
/// SQLite) are; an async backend wraps this instead of changing it.
pub trait ThreadStore {
    fn append(&self, message: &StoredMessage) -> Result<()>;
    /// Newest last, at most `limit`.
    fn history(&self, thread_id: &str, limit: usize) -> Result<Vec<StoredMessage>>;
    /// Inserts, or updates model, status, usage, end and error of an existing run.
    fn save_run(&self, run: &RunRecord) -> Result<()>;
    /// `event` is a run event object with `type` and `runId`. Returns its sequence number.
    fn record_event(&self, event: &Value) -> Result<u64>;
    fn approval(&self, approval_id: &str) -> Result<Option<ApprovalRecord>>;
    fn approval_for_call(
        &self,
        thread_id: &str,
        tool_call_id: &str,
    ) -> Result<Option<ApprovalRecord>>;
    fn save_approval(&self, record: &ApprovalRecord) -> Result<()>;
    fn pending_approvals(&self, thread_id: &str) -> Result<Vec<ApprovalRecord>>;
    fn approval_states(&self, thread_id: &str) -> Result<HashMap<String, ApprovalStatus>>;
}

/// For tests and for wasm until a real backend exists. Same behaviour as the SQLite adapter.
#[derive(Default)]
pub struct MemoryThreadStore {
    inner: Mutex<Inner>,
}

#[derive(Default)]
struct Inner {
    messages: Vec<StoredMessage>,
    runs: Vec<RunRecord>,
    events: Vec<Value>,
    approvals: Vec<ApprovalRecord>,
}

impl MemoryThreadStore {
    fn with<T>(&self, f: impl FnOnce(&mut Inner) -> T) -> Result<T> {
        let mut inner = self
            .inner
            .lock()
            .map_err(|e| StoreError::Backend(e.to_string()))?;
        Ok(f(&mut inner))
    }
}

impl ThreadStore for MemoryThreadStore {
    fn append(&self, message: &StoredMessage) -> Result<()> {
        self.with(|s| s.messages.push(message.clone()))
    }

    fn history(&self, thread_id: &str, limit: usize) -> Result<Vec<StoredMessage>> {
        self.with(|s| {
            let mine: Vec<_> = s
                .messages
                .iter()
                .filter(|m| m.thread_id == thread_id)
                .cloned()
                .collect();
            mine[mine.len().saturating_sub(limit)..].to_vec()
        })
    }

    fn save_run(&self, run: &RunRecord) -> Result<()> {
        self.with(|s| match s.runs.iter_mut().find(|r| r.id == run.id) {
            Some(existing) => {
                existing.model = run.model.clone();
                existing.status = run.status;
                existing.usage = run.usage;
                existing.ended_at = run.ended_at.clone();
                existing.error = run.error.clone();
            }
            None => s.runs.push(run.clone()),
        })
    }

    fn record_event(&self, event: &Value) -> Result<u64> {
        self.with(|s| {
            s.events.push(event.clone());
            s.events.len() as u64
        })
    }

    fn approval(&self, approval_id: &str) -> Result<Option<ApprovalRecord>> {
        self.with(|s| {
            s.approvals
                .iter()
                .find(|a| a.approval_id == approval_id)
                .cloned()
        })
    }

    fn approval_for_call(
        &self,
        thread_id: &str,
        tool_call_id: &str,
    ) -> Result<Option<ApprovalRecord>> {
        self.with(|s| {
            s.approvals
                .iter()
                .rev()
                .find(|a| a.thread_id == thread_id && a.tool_call_id == tool_call_id)
                .cloned()
        })
    }

    fn save_approval(&self, record: &ApprovalRecord) -> Result<()> {
        self.with(|s| {
            match s
                .approvals
                .iter_mut()
                .find(|a| a.approval_id == record.approval_id)
            {
                Some(existing) => {
                    existing.status = record.status;
                    existing.output = record.output.clone();
                }
                None => s.approvals.push(record.clone()),
            }
        })
    }

    fn pending_approvals(&self, thread_id: &str) -> Result<Vec<ApprovalRecord>> {
        self.with(|s| {
            s.approvals
                .iter()
                .filter(|a| a.thread_id == thread_id && a.status == ApprovalStatus::Pending)
                .cloned()
                .collect()
        })
    }

    fn approval_states(&self, thread_id: &str) -> Result<HashMap<String, ApprovalStatus>> {
        self.with(|s| {
            s.approvals
                .iter()
                .filter(|a| a.thread_id == thread_id)
                .map(|a| (a.approval_id.clone(), a.status))
                .collect()
        })
    }
}

/// Behaviour every `ThreadStore` adapter must have; each adapter's tests run it.
#[cfg(test)]
pub(crate) fn contract(store: &dyn ThreadStore) {
    use serde_json::json;
    let msg = |id: &str, thread: &str| StoredMessage {
        id: id.into(),
        thread_id: thread.into(),
        message: json!({ "role": "user", "content": id }),
        run_id: None,
        model: None,
        usage: None,
        origin: None,
        created_at: "2026-12-10T00:00:00Z".into(),
    };
    for id in ["a", "b", "c"] {
        store.append(&msg(id, "t")).unwrap();
    }
    store.append(&msg("other", "u")).unwrap();
    let ids: Vec<_> = store
        .history("t", 2)
        .unwrap()
        .into_iter()
        .map(|m| m.id)
        .collect();
    assert_eq!(
        ids,
        ["b", "c"],
        "history is the newest `limit`, oldest first"
    );

    let mut run = RunRecord {
        id: "r1".into(),
        thread_id: "t".into(),
        parent_run_id: None,
        trigger: Trigger::Chat,
        model: "m".into(),
        status: RunStatus::Running,
        usage: Usage::default(),
        started_at: "s".into(),
        ended_at: None,
        error: None,
    };
    store.save_run(&run).unwrap();
    run.status = RunStatus::Done;
    run.ended_at = Some("e".into());
    store.save_run(&run).unwrap();

    assert_eq!(
        store
            .record_event(&json!({ "type": "run.start", "runId": "r1" }))
            .unwrap(),
        1
    );
    assert_eq!(
        store
            .record_event(&json!({ "type": "run.end", "runId": "r1" }))
            .unwrap(),
        2
    );

    let mut approval = ApprovalRecord {
        approval_id: "ap1".into(),
        tool_call_id: "call1".into(),
        run_id: "r1".into(),
        thread_id: "t".into(),
        tool: "send_email".into(),
        args: json!({ "to": "a@b.co" }),
        status: ApprovalStatus::Pending,
        output: None,
    };
    store.save_approval(&approval).unwrap();
    assert_eq!(store.pending_approvals("t").unwrap().len(), 1);
    approval.status = ApprovalStatus::Done;
    approval.output = Some("sent".into());
    store.save_approval(&approval).unwrap();
    assert!(store.pending_approvals("t").unwrap().is_empty());
    assert_eq!(
        store.approval("ap1").unwrap().unwrap().output.as_deref(),
        Some("sent")
    );
    assert_eq!(
        store
            .approval_for_call("t", "call1")
            .unwrap()
            .unwrap()
            .approval_id,
        "ap1"
    );
    assert_eq!(
        store.approval_states("t").unwrap()["ap1"],
        ApprovalStatus::Done
    );
}

#[cfg(test)]
mod tests {
    #[test]
    fn memory_store_meets_the_contract() {
        super::contract(&super::MemoryThreadStore::default());
    }
}
