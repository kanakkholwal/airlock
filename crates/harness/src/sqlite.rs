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
        conn.execute(USAGE_TABLE, [])?;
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

/// A run and the helpers it started, as cloud's `GET /runs` lists them.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct RunWithHelpers {
    #[serde(flatten)]
    pub run: RunRecord,
    pub helpers: Vec<RunRecord>,
}

const RUN_COLUMNS: &str =
    "id, threadId, parentRunId, trigger, model, status, usage, startedAt, endedAt, error";

type RunRow = (
    String,
    String,
    Opt,
    String,
    String,
    String,
    String,
    String,
    Opt,
    Opt,
);

fn run_row(row: &Row) -> rusqlite::Result<RunRow> {
    Ok((
        row.get(0)?,
        row.get(1)?,
        row.get(2)?,
        row.get(3)?,
        row.get(4)?,
        row.get(5)?,
        row.get(6)?,
        row.get(7)?,
        row.get(8)?,
        row.get(9)?,
    ))
}

fn to_run(r: RunRow) -> Result<RunRecord> {
    let (id, thread_id, parent_run_id, trigger, model, status, usage, started_at, ended_at, error) =
        r;
    Ok(RunRecord {
        id,
        thread_id,
        parent_run_id,
        trigger: parse(&trigger)?,
        model,
        status: parse(&status)?,
        usage: serde_json::from_str(&usage)?,
        started_at,
        ended_at,
        error,
    })
}

/// The read side of the run log (cloud's `sqlRunLog`): lists, timelines and restart clean-up.
impl SqliteThreadStore {
    fn select_runs(&self, filter: &str, arg: &dyn rusqlite::ToSql) -> Result<Vec<RunRecord>> {
        let rows = self.with(|c| {
            let mut stmt = c.prepare(&format!("SELECT {RUN_COLUMNS} FROM runs WHERE {filter}"))?;
            let rows = stmt
                .query_map([arg], run_row)?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })?;
        rows.into_iter().map(to_run).collect()
    }

    /// The newest runs that are not helpers, each with the helpers it started.
    pub fn runs(&self, limit: usize) -> Result<Vec<RunWithHelpers>> {
        let roots = self.select_runs(
            "parentRunId IS NULL ORDER BY rowid DESC LIMIT ?1",
            &(limit as i64),
        )?;
        roots
            .into_iter()
            .map(|run| {
                let helpers = self.children(&run.id)?;
                Ok(RunWithHelpers { run, helpers })
            })
            .collect()
    }

    pub fn children(&self, run_id: &str) -> Result<Vec<RunRecord>> {
        self.select_runs("parentRunId = ?1 ORDER BY rowid", &run_id)
    }

    /// One run's events and its helpers', in order, for `activity::build_activity`.
    pub fn timeline(&self, run_id: &str) -> Result<Vec<crate::activity::StoredEvent>> {
        let rows = self.with(|c| {
            let mut stmt = c.prepare(
                "SELECT seq, runId, type, data, at FROM run_events
                 WHERE runId = ?1 OR runId IN (SELECT id FROM runs WHERE parentRunId = ?1) ORDER BY seq",
            )?;
            let rows = stmt
                .query_map(params![run_id], |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, String>(3)?,
                        row.get::<_, String>(4)?,
                    ))
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(rows)
        })?;
        rows.into_iter()
            .map(|(seq, run_id, kind, data, at)| {
                let mut event: serde_json::Map<String, Value> = serde_json::from_str(&data)?;
                event.insert("type".into(), Value::String(kind));
                event.insert("runId".into(), Value::String(run_id));
                Ok(crate::activity::StoredEvent {
                    seq: seq as u64,
                    at,
                    event: Value::Object(event),
                })
            })
            .collect()
    }

    /// After a restart nothing is running; say so instead of showing a run that never ends.
    pub fn fail_interrupted(&self, at: &str) -> Result<usize> {
        self.with(|c| {
            Ok(c.execute(
                "UPDATE runs SET status = 'failed', error = 'Interrupted by a restart.', endedAt = ?1 WHERE status = 'running'",
                params![at],
            )?)
        })
    }
}

/// Daily usage on this device. Cloud keeps the same rows in D1 (migrations/0005, plus a user id).
const USAGE_TABLE: &str = "CREATE TABLE IF NOT EXISTS usage_daily (day TEXT NOT NULL, agent TEXT NOT NULL,
    model TEXT NOT NULL, local INTEGER NOT NULL DEFAULT 0, calls INTEGER NOT NULL DEFAULT 0,
    input INTEGER NOT NULL DEFAULT 0, output INTEGER NOT NULL DEFAULT 0, cachedInput INTEGER NOT NULL DEFAULT 0,
    reasoning INTEGER NOT NULL DEFAULT 0, costUsd REAL NOT NULL DEFAULT 0, savedUsd REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (day, agent, model))";

const SUMS: &str = "COALESCE(SUM(calls), 0), COALESCE(SUM(input), 0), COALESCE(SUM(output), 0), COALESCE(SUM(costUsd), 0), COALESCE(SUM(savedUsd), 0)";

fn totals_at(row: &Row, from: usize) -> rusqlite::Result<crate::usage::UsageTotals> {
    Ok(crate::usage::UsageTotals {
        calls: row.get::<_, i64>(from)? as u64,
        input: row.get::<_, i64>(from + 1)? as u64,
        output: row.get::<_, i64>(from + 2)? as u64,
        cost_usd: row.get(from + 3)?,
        saved_usd: row.get(from + 4)?,
    })
}

/// The usage ledger (cloud's `usageLedger`) and clearing, which the person can do at any time.
impl SqliteThreadStore {
    /// Sums each row into its day, agent and model.
    pub fn add_usage(&self, rows: &[crate::usage::UsageRow]) -> Result<()> {
        self.with(|c| {
            for r in rows {
                c.execute(
                    "INSERT INTO usage_daily (day, agent, model, local, calls, input, output, cachedInput, reasoning, costUsd, savedUsd)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
                     ON CONFLICT (day, agent, model) DO UPDATE SET calls = calls + excluded.calls, input = input + excluded.input,
                     output = output + excluded.output, cachedInput = cachedInput + excluded.cachedInput,
                     reasoning = reasoning + excluded.reasoning, costUsd = costUsd + excluded.costUsd, savedUsd = savedUsd + excluded.savedUsd",
                    params![r.day, r.agent, r.model, r.local, r.calls as i64, r.input as i64, r.output as i64, r.cached_input as i64, r.reasoning as i64, r.cost_usd, r.saved_usd],
                )?;
            }
            Ok(())
        })
    }

    /// Totals since `since` (YYYY-MM-DD), by day, model and agent.
    pub fn usage_summary(&self, since: &str) -> Result<crate::usage::UsageSummary> {
        use crate::usage::{AgentTotals, DayTotals, ModelTotals, UsageSummary};
        self.with(|c| {
            let totals = c.query_row(&format!("SELECT {SUMS} FROM usage_daily WHERE day >= ?1"), params![since], |r| totals_at(r, 0))?;
            let days = c
                .prepare(&format!("SELECT day, {SUMS} FROM usage_daily WHERE day >= ?1 GROUP BY day ORDER BY day"))?
                .query_map(params![since], |r| Ok(DayTotals { day: r.get(0)?, totals: totals_at(r, 1)? }))?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            let models = c
                .prepare(&format!("SELECT model, MAX(local), {SUMS} FROM usage_daily WHERE day >= ?1 GROUP BY model ORDER BY model"))?
                .query_map(params![since], |r| Ok(ModelTotals { model: r.get(0)?, local: r.get::<_, i64>(1)? == 1, totals: totals_at(r, 2)? }))?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            let agents = c
                .prepare(&format!("SELECT agent, {SUMS} FROM usage_daily WHERE day >= ?1 GROUP BY agent ORDER BY agent"))?
                .query_map(params![since], |r| Ok(AgentTotals { agent: r.get(0)?, totals: totals_at(r, 1)? }))?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(UsageSummary { since: since.to_owned(), totals, days, models, agents, baseline: crate::usage::baseline_info() })
        })
    }

    /// Deletes every usage total. Runs and chats are untouched.
    pub fn clear_usage(&self) -> Result<usize> {
        self.with(|c| Ok(c.execute("DELETE FROM usage_daily", [])?))
    }

    /// Deletes finished runs and their events; a run still in progress is kept so it can finish.
    pub fn clear_runs(&self) -> Result<usize> {
        self.with(|c| {
            c.execute(
                "DELETE FROM run_events WHERE runId NOT IN (SELECT id FROM runs WHERE status = 'running')",
                [],
            )?;
            c.execute("DELETE FROM approvals WHERE runId NOT IN (SELECT id FROM runs WHERE status = 'running')", [])?;
            Ok(c.execute("DELETE FROM runs WHERE status != 'running'", [])?)
        })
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
    fn lists_runs_with_helpers_and_rebuilds_their_activity() {
        use crate::store::{RunStatus, Trigger, Usage};
        let store =
            SqliteThreadStore::open(Connection::open_in_memory().unwrap(), clock()).unwrap();
        let run = |id: &str, parent: Option<&str>, status| RunRecord {
            id: id.into(),
            thread_id: "t".into(),
            parent_run_id: parent.map(str::to_owned),
            trigger: if parent.is_some() {
                Trigger::Delegate
            } else {
                Trigger::Chat
            },
            model: "m".into(),
            status,
            usage: Usage::default(),
            started_at: "s".into(),
            ended_at: None,
            error: None,
        };
        store
            .save_run(&run("r1", None, RunStatus::Running))
            .unwrap();
        store
            .save_run(&run("r2", Some("r1"), RunStatus::Done))
            .unwrap();
        let start = |id: &str, parent: Option<&str>| {
            let mut e = serde_json::json!({ "type": "run.start", "runId": id, "threadId": "t", "agent": "a", "trigger": "chat", "model": "m" });
            if let Some(p) = parent {
                e["parentRunId"] = p.into();
                e["trigger"] = "delegate".into();
            }
            e
        };
        store.record_event(&start("r1", None)).unwrap();
        store.record_event(&start("r2", Some("r1"))).unwrap();
        let listed = store.runs(10).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].helpers[0].id, "r2");
        let tree = crate::activity::build_activity("r1", &store.timeline("r1").unwrap()).unwrap();
        assert_eq!(tree.helpers[0].run_id, "r2");
        assert_eq!(store.fail_interrupted("later").unwrap(), 1);
        assert_eq!(store.runs(10).unwrap()[0].run.status, RunStatus::Failed);
        store
            .save_run(&run("r3", None, RunStatus::Running))
            .unwrap();
        assert_eq!(
            store.clear_runs().unwrap(),
            2,
            "finished runs go, the live one stays"
        );
        assert_eq!(
            store
                .runs(10)
                .unwrap()
                .iter()
                .map(|r| r.run.id.as_str())
                .collect::<Vec<_>>(),
            ["r3"]
        );
        assert!(store.timeline("r1").unwrap().is_empty());
    }

    #[test]
    fn usage_sums_by_day_model_and_agent_and_clears() {
        use crate::usage::UsageRow;
        let store =
            SqliteThreadStore::open(Connection::open_in_memory().unwrap(), clock()).unwrap();
        let row = |day: &str, model: &str, local: bool, cost: f64| UsageRow {
            day: day.into(),
            agent: "Assistant".into(),
            model: model.into(),
            local,
            calls: 1,
            input: 100,
            output: 50,
            cached_input: 0,
            reasoning: 0,
            cost_usd: cost,
            saved_usd: if local { 0.01 } else { 0.0 },
        };
        store
            .add_usage(&[
                row("2026-12-10", "local:qwen", true, 0.0),
                row("2026-12-10", "@cf/m", false, 0.002),
            ])
            .unwrap();
        store
            .add_usage(&[row("2026-12-11", "local:qwen", true, 0.0)])
            .unwrap();
        let s = store.usage_summary("2026-12-01").unwrap();
        assert_eq!((s.totals.calls, s.totals.input), (3, 300));
        assert!((s.totals.saved_usd - 0.02).abs() < 1e-9);
        assert_eq!(
            s.days.iter().map(|d| d.totals.calls).collect::<Vec<_>>(),
            [2, 1]
        );
        assert_eq!(
            s.models
                .iter()
                .map(|m| (m.model.as_str(), m.local))
                .collect::<Vec<_>>(),
            [("@cf/m", false), ("local:qwen", true)]
        );
        let json = serde_json::to_value(&s).unwrap();
        assert_eq!(
            json["days"][0]["costUsd"], 0.002,
            "same JSON shape as cloud"
        );
        assert_eq!(store.clear_usage().unwrap(), 3);
        assert_eq!(store.usage_summary("2026-12-01").unwrap().totals.calls, 0);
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
