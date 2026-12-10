//! `ThreadStore` on rusqlite, using the tables in `packages/catalog/harness/store-schema.json`,
//! the same statements `apps/cloud` runs on Durable Object SQLite.

use crate::store::{
    ApprovalRecord, ApprovalStatus, Result, RunRecord, StoreError, StoredMessage, ThreadStore,
};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Mutex;

const SCHEMA: &str = include_str!("../../../packages/catalog/harness/store-schema.json");

impl From<rusqlite::Error> for StoreError {
    fn from(e: rusqlite::Error) -> Self {
        StoreError::Backend(e.to_string())
    }
}

#[derive(Deserialize)]
struct Schema {
    statements: Vec<String>,
}

/// The host's clock as an ISO 8601 UTC string; the core has no clock of its own (wasm has none).
pub type Clock = Box<dyn Fn() -> String + Send + Sync>;

pub struct SqliteThreadStore {
    conn: Mutex<Connection>,
    now: Clock,
}

impl SqliteThreadStore {
    /// Creates the shared tables if missing. Safe on every start.
    pub fn open(conn: Connection, now: Clock) -> Result<Self> {
        let schema: Schema = serde_json::from_str(SCHEMA)?;
        for statement in &schema.statements {
            conn.execute(statement, [])?;
        }
        Ok(Self {
            conn: Mutex::new(conn),
            now,
        })
    }

    fn with<T>(&self, f: impl FnOnce(&Connection) -> Result<T>) -> Result<T> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| StoreError::Backend(e.to_string()))?;
        f(&conn)
    }
}

/// Enums are stored as their JSON names (`"done"`), so serde does the mapping both ways.
fn name<T: serde::Serialize>(value: &T) -> Result<String> {
    match serde_json::to_value(value)? {
        Value::String(s) => Ok(s),
        other => Ok(other.to_string()),
    }
}

fn parse<T: serde::de::DeserializeOwned>(name: &str) -> Result<T> {
    Ok(serde_json::from_value(Value::String(name.to_owned()))?)
}

type Opt = Option<String>;
type MessageRow = (String, String, String, Opt, Opt, Opt, Opt, String);
type ApprovalRow = (String, String, String, String, String, String, String, Opt);

fn message(row: &Row) -> rusqlite::Result<MessageRow> {
    Ok((
        row.get(0)?,
        row.get(1)?,
        row.get(2)?,
        row.get(3)?,
        row.get(4)?,
        row.get(5)?,
        row.get(6)?,
        row.get(7)?,
    ))
}

fn approval(row: &Row) -> rusqlite::Result<ApprovalRow> {
    Ok((
        row.get(0)?,
        row.get(1)?,
        row.get(2)?,
        row.get(3)?,
        row.get(4)?,
        row.get(5)?,
        row.get(6)?,
        row.get(7)?,
    ))
}

fn to_approval(
    (approval_id, tool_call_id, run_id, thread_id, tool, args, status, output): ApprovalRow,
) -> Result<ApprovalRecord> {
    Ok(ApprovalRecord {
        approval_id,
        tool_call_id,
        run_id,
        thread_id,
        tool,
        args: serde_json::from_str(&args)?,
        status: parse(&status)?,
        output,
    })
}

const APPROVAL_COLUMNS: &str =
    "approvalId, toolCallId, runId, threadId, tool, args, status, output";

impl ThreadStore for SqliteThreadStore {
    fn append(&self, m: &StoredMessage) -> Result<()> {
        let role = m.message["role"].as_str().unwrap_or("user").to_owned();
        let usage = m.usage.as_ref().map(serde_json::to_string).transpose()?;
        let origin = m.origin.as_ref().map(name).transpose()?;
        self.with(|c| {
            c.execute(
                "INSERT INTO messages (id, threadId, role, body, model, usage, runId, origin, createdAt) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![m.id, m.thread_id, role, m.message.to_string(), m.model, usage, m.run_id, origin, m.created_at],
            )?;
            Ok(())
        })
    }

    fn history(&self, thread_id: &str, limit: usize) -> Result<Vec<StoredMessage>> {
        let rows = self.with(|c| {
            let mut stmt = c.prepare(
                "SELECT id, threadId, body, model, usage, runId, origin, createdAt FROM messages WHERE threadId = ?1 ORDER BY rowid DESC LIMIT ?2",
            )?;
            let rows = stmt.query_map(params![thread_id, limit as i64], message)?.collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })?;
        rows.into_iter()
            .rev()
            .map(
                |(id, thread_id, body, model, usage, run_id, origin, created_at)| {
                    Ok(StoredMessage {
                        id,
                        thread_id,
                        message: serde_json::from_str(&body)?,
                        run_id,
                        model,
                        usage: usage.as_deref().map(serde_json::from_str).transpose()?,
                        origin: origin.as_deref().map(parse).transpose()?,
                        created_at,
                    })
                },
            )
            .collect()
    }

    fn save_run(&self, r: &RunRecord) -> Result<()> {
        let (trigger, status, usage) = (
            name(&r.trigger)?,
            name(&r.status)?,
            serde_json::to_string(&r.usage)?,
        );
        self.with(|c| {
            c.execute(
                "INSERT INTO runs (id, threadId, parentRunId, trigger, model, status, usage, startedAt, endedAt, error)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                 ON CONFLICT (id) DO UPDATE SET model = excluded.model, status = excluded.status, usage = excluded.usage,
                 endedAt = excluded.endedAt, error = excluded.error",
                params![r.id, r.thread_id, r.parent_run_id, trigger, r.model, status, usage, r.started_at, r.ended_at, r.error],
            )?;
            Ok(())
        })
    }

    fn record_event(&self, event: &Value) -> Result<u64> {
        let mut data = event.as_object().cloned().unwrap_or_default();
        let kind = data
            .remove("type")
            .and_then(|v| v.as_str().map(str::to_owned))
            .unwrap_or_default();
        let run_id = data
            .remove("runId")
            .and_then(|v| v.as_str().map(str::to_owned))
            .unwrap_or_default();
        let at = (self.now)();
        self.with(|c| {
            let seq: i64 = c.query_row(
                "INSERT INTO run_events (runId, type, data, at) VALUES (?1, ?2, ?3, ?4) RETURNING seq",
                params![run_id, kind, Value::Object(data).to_string(), at],
                |row| row.get(0),
            )?;
            Ok(seq as u64)
        })
    }

    fn approval(&self, approval_id: &str) -> Result<Option<ApprovalRecord>> {
        let row = self.with(|c| {
            Ok(c.query_row(
                &format!("SELECT {APPROVAL_COLUMNS} FROM approvals WHERE approvalId = ?1"),
                params![approval_id],
                approval,
            )
            .optional()?)
        })?;
        row.map(to_approval).transpose()
    }

    fn approval_for_call(
        &self,
        thread_id: &str,
        tool_call_id: &str,
    ) -> Result<Option<ApprovalRecord>> {
        let row = self.with(|c| {
            Ok(c.query_row(
                &format!("SELECT {APPROVAL_COLUMNS} FROM approvals WHERE threadId = ?1 AND toolCallId = ?2 ORDER BY rowid DESC LIMIT 1"),
                params![thread_id, tool_call_id],
                approval,
            )
            .optional()?)
        })?;
        row.map(to_approval).transpose()
    }

    fn save_approval(&self, a: &ApprovalRecord) -> Result<()> {
        let status = name(&a.status)?;
        self.with(|c| {
            c.execute(
                "INSERT INTO approvals (approvalId, toolCallId, runId, threadId, tool, args, status, output) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                 ON CONFLICT (approvalId) DO UPDATE SET status = excluded.status, output = excluded.output",
                params![a.approval_id, a.tool_call_id, a.run_id, a.thread_id, a.tool, a.args.to_string(), status, a.output],
            )?;
            Ok(())
        })
    }

    fn pending_approvals(&self, thread_id: &str) -> Result<Vec<ApprovalRecord>> {
        let rows = self.with(|c| {
            let mut stmt = c.prepare(&format!("SELECT {APPROVAL_COLUMNS} FROM approvals WHERE threadId = ?1 AND status = 'pending' ORDER BY rowid"))?;
            let rows = stmt.query_map(params![thread_id], approval)?.collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })?;
        rows.into_iter().map(to_approval).collect()
    }

    fn approval_states(&self, thread_id: &str) -> Result<HashMap<String, ApprovalStatus>> {
        let rows = self.with(|c| {
            let mut stmt =
                c.prepare("SELECT approvalId, status FROM approvals WHERE threadId = ?1")?;
            let rows = stmt
                .query_map(params![thread_id], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })?;
        rows.into_iter()
            .map(|(id, status)| Ok((id, parse(&status)?)))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sqlite_store_meets_the_contract() {
        let store =
            SqliteThreadStore::open(Connection::open_in_memory().unwrap(), clock()).unwrap();
        crate::store::contract(&store);
    }

    fn clock() -> Clock {
        Box::new(|| "2026-12-10T00:00:00Z".to_owned())
    }

    #[test]
    fn opening_twice_keeps_data() {
        let path = std::env::temp_dir().join(format!("airlock-harness-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = SqliteThreadStore::open(Connection::open(&path).unwrap(), clock()).unwrap();
        crate::store::contract(&store);
        drop(store);
        let again = SqliteThreadStore::open(Connection::open(&path).unwrap(), clock()).unwrap();
        assert_eq!(again.history("t", 10).unwrap().len(), 3);
        drop(again);
        let _ = std::fs::remove_file(&path);
    }
}
