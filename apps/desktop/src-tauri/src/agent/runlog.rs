//! The assistant's runs, recorded as the shared run events (packages/catalog/harness/events.json)
//! in `runs.db`, so the run inspector in `@airlock/ui` draws desktop runs exactly like cloud ones.
//! Recording never stops a chat: a failed write is logged and the reply goes on.

use airlock_harness::activity::{build_activity, clip_preview};
use airlock_harness::events::{subject_of, Card, Decision, Resolution, RunEvent};
use airlock_harness::permissions::Effect;
use airlock_harness::sqlite::SqliteThreadStore;
use airlock_harness::store::{RunRecord, RunStatus, ThreadStore, Trigger, Usage};
use airlock_harness::usage::{cost_usd, saved_usd, UsageRow};
use serde_json::Value;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Manager, State};

/// The desktop has one assistant and one run log.
const AGENT: &str = "Assistant";
const THREAD: &str = "chat";

pub struct RunLog {
    store: Option<SqliteThreadStore>,
}

fn now() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

fn new_run_id() -> String {
    static SEQ: AtomicU64 = AtomicU64::new(0);
    format!(
        "run_{:x}{:04x}",
        chrono::Utc::now().timestamp_millis(),
        SEQ.fetch_add(1, Ordering::Relaxed) & 0xffff
    )
}

/// Opens `runs.db` and marks runs a previous session left running as failed.
pub fn manage(app: &AppHandle) {
    let store = crate::portable::app_data_dir(app)
        .map_err(|e| e.to_string())
        .and_then(|dir| rusqlite::Connection::open(dir.join("runs.db")).map_err(|e| e.to_string()))
        .and_then(|conn| SqliteThreadStore::open(conn, Box::new(now)).map_err(|e| e.to_string()));
    let store = match store {
        Ok(s) => {
            let _ = s.fail_interrupted(&now());
            Some(s)
        }
        Err(e) => {
            log::warn!("The run log is unavailable, so runs will not be recorded: {e}");
            None
        }
    };
    app.manage(Arc::new(RunLog { store }));
}

/// Records one chat reply as a run. Every method is best effort.
pub struct Recorder {
    log: Arc<RunLog>,
    run: RunRecord,
    /// Runs on this computer: free, and its tokens count as saved against the cloud baseline.
    local: bool,
}

impl Recorder {
    pub fn start(app: &AppHandle, model: &str, local: bool) -> Self {
        let log = app.state::<Arc<RunLog>>().inner().clone();
        let run = RunRecord {
            id: new_run_id(),
            thread_id: THREAD.into(),
            parent_run_id: None,
            trigger: Trigger::Chat,
            model: model.into(),
            status: RunStatus::Running,
            usage: Usage::default(),
            started_at: now(),
            ended_at: None,
            error: None,
        };
        let recorder = Self { log, run, local };
        recorder.save();
        recorder.emit(RunEvent::RunStart {
            run_id: recorder.run.id.clone(),
            thread_id: THREAD.into(),
            agent: AGENT.into(),
            trigger: Trigger::Chat,
            model: model.into(),
            parent_run_id: None,
        });
        recorder
    }

    pub fn id(&self) -> &str {
        &self.run.id
    }

    fn save(&self) {
        if let Some(store) = &self.log.store {
            if let Err(e) = store.save_run(&self.run) {
                log::warn!("Could not save run {}: {e}", self.run.id);
            }
        }
    }

    fn emit(&self, event: RunEvent) {
        let Some(store) = &self.log.store else { return };
        match serde_json::to_value(&event) {
            Ok(v) => {
                if let Err(e) = store.record_event(&v) {
                    log::warn!("Could not record a run event: {e}");
                }
            }
            Err(e) => log::warn!("Could not encode a run event: {e}"),
        }
    }

    /// Prices the call with the model's catalog price and adds it to the usage ledger.
    pub fn model_end(&mut self, step: u32, ms: u64, ttft_ms: Option<u64>, input: u64, output: u64) {
        let cost = cost_usd(self.local, &self.run.model, input, output);
        let usage = Usage {
            input,
            output,
            cost_usd: cost,
            ..Usage::default()
        };
        self.run.usage.input += input;
        self.run.usage.output += output;
        self.run.usage.cost_usd += cost;
        if let Some(store) = &self.log.store {
            let row = UsageRow {
                day: now()[..10].to_owned(),
                agent: AGENT.into(),
                model: self.run.model.clone(),
                local: self.local,
                calls: 1,
                input,
                output,
                cached_input: 0,
                reasoning: 0,
                cost_usd: cost,
                saved_usd: saved_usd(self.local, input, output),
            };
            if let Err(e) = store.add_usage(&[row]) {
                log::warn!("Could not record usage: {e}");
            }
        }
        self.emit(RunEvent::ModelEnd {
            run_id: self.run.id.clone(),
            model: self.run.model.clone(),
            usage,
            ms,
            finish: "stop".into(),
            step: Some(step),
            ttft_ms,
        });
    }

    pub fn tool_start(&self, call_id: &str, tool: &str, effect: Effect, args: &Value, step: u32) {
        self.emit(RunEvent::ToolStart {
            run_id: self.run.id.clone(),
            call_id: call_id.into(),
            tool: tool.into(),
            effect,
            target: subject_of(args).map(|t| clip_preview(&t)),
            args: Some(airlock_harness::activity::clip(&args.to_string(), 500)),
            step: Some(step),
        });
    }

    pub fn tool_end(
        &self,
        call_id: &str,
        tool: &str,
        ok: bool,
        ms: u64,
        output: &str,
        card: Option<Card>,
    ) {
        self.emit(RunEvent::ToolEnd {
            run_id: self.run.id.clone(),
            call_id: call_id.into(),
            tool: tool.into(),
            ok,
            ms,
            bytes: output.len() as u64,
            preview: Some(clip_preview(output)),
            card,
        });
    }

    pub fn denied(&self, tool: &str, reason: &str) {
        self.emit(RunEvent::PermissionDecided {
            run_id: self.run.id.clone(),
            tool: tool.into(),
            decision: Decision::Deny,
            rule: "desktop".into(),
            reason: reason.into(),
            target: None,
        });
    }

    /// The desktop answers approvals by call id, so the call id is also the approval id.
    pub fn asked(&self, call_id: &str, tool: &str, args: &Value) {
        self.emit(RunEvent::ApprovalRequested {
            run_id: self.run.id.clone(),
            approval_id: call_id.into(),
            call_id: call_id.into(),
            tool: tool.into(),
            args: args.clone(),
        });
    }

    pub fn resolved(&self, call_id: &str, tool: &str, approved: bool) {
        self.emit(RunEvent::ApprovalResolved {
            run_id: self.run.id.clone(),
            approval_id: call_id.into(),
            call_id: call_id.into(),
            tool: tool.into(),
            decision: if approved {
                Resolution::Approved
            } else {
                Resolution::Rejected
            },
        });
    }

    pub fn finish(mut self, status: RunStatus, error: Option<String>) {
        self.run.status = status;
        self.run.ended_at = Some(now());
        self.run.error = error.clone();
        self.save();
        self.emit(RunEvent::RunEnd {
            run_id: self.run.id.clone(),
            status,
            usage: self.run.usage,
            error,
        });
    }
}

/// The newest runs with their helpers, as JSON in cloud's `GET /runs` shape.
#[tauri::command]
#[specta::specta]
pub fn runs_list(log: State<'_, Arc<RunLog>>) -> Result<String, String> {
    let store = log.store.as_ref().ok_or("The run log is unavailable.")?;
    let runs = store.runs(50).map_err(|e| e.to_string())?;
    serde_json::to_string(&runs).map_err(|e| e.to_string())
}

/// One run as the inspector's activity tree, as JSON in cloud's `GET /runs/:id/activity` shape.
#[tauri::command]
#[specta::specta]
pub fn run_activity(log: State<'_, Arc<RunLog>>, run_id: String) -> Result<String, String> {
    let store = log.store.as_ref().ok_or("The run log is unavailable.")?;
    let events = store.timeline(&run_id).map_err(|e| e.to_string())?;
    let tree = build_activity(&run_id, &events).ok_or("No such run.")?;
    serde_json::to_string(&tree).map_err(|e| e.to_string())
}

fn store_of(log: &RunLog) -> Result<&SqliteThreadStore, String> {
    log.store
        .as_ref()
        .ok_or_else(|| "The run log is unavailable.".to_string())
}

/// Tokens, cost and local savings for the last `days` days, as JSON in cloud's `GET /api/usage` shape.
#[tauri::command]
#[specta::specta]
pub fn usage_summary(log: State<'_, Arc<RunLog>>, days: u32) -> Result<String, String> {
    let days = days.clamp(1, 366) as i64;
    let since = (chrono::Utc::now() - chrono::Duration::days(days - 1))
        .format("%Y-%m-%d")
        .to_string();
    let summary = store_of(&log)?
        .usage_summary(&since)
        .map_err(|e| e.to_string())?;
    serde_json::to_string(&summary).map_err(|e| e.to_string())
}

/// Deletes every usage total on this computer. Runs and chats stay.
#[tauri::command]
#[specta::specta]
pub fn usage_clear(log: State<'_, Arc<RunLog>>) -> Result<(), String> {
    store_of(&log)?
        .clear_usage()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Deletes finished runs and their steps. Chats stay; a reply's activity link then finds nothing.
#[tauri::command]
#[specta::specta]
pub fn runs_clear(log: State<'_, Arc<RunLog>>) -> Result<(), String> {
    store_of(&log)?
        .clear_runs()
        .map(|_| ())
        .map_err(|e| e.to_string())
}
