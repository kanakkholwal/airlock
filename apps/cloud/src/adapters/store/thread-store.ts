import type { RunEvent } from "../../contracts/events";
import type { StoredMessage } from "../../contracts/message";
import type { ApprovalRecord, ApprovalStatus, RunRecord, ThreadStore } from "../../ports";

type Value = string | number | boolean | null;
export type Sql = <T = Record<string, Value>>(strings: TemplateStringsArray, ...values: Value[]) => T[];

/** Idempotent; runs on every DO start. Order by rowid, since timestamps tie within a millisecond. */
export function migrate(sql: Sql): void {
	// Earlier shapes (own message parts, no helper columns) never shipped; rebuild instead of migrating.
	const msgCols = sql<{ name: string }>`SELECT name FROM pragma_table_info('messages')`.map((c) => c.name);
	const runCols = sql<{ name: string }>`SELECT name FROM pragma_table_info('runs')`.map((c) => c.name);
	if ((msgCols.length && !msgCols.includes("body")) || (runCols.length && !runCols.includes("parentRunId"))) {
		sql`DROP TABLE IF EXISTS messages`;
		sql`DROP TABLE IF EXISTS runs`;
		sql`DROP TABLE IF EXISTS run_events`;
		sql`DROP TABLE IF EXISTS tool_calls`;
	}
	sql`CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, threadId TEXT NOT NULL, role TEXT NOT NULL, body TEXT NOT NULL,
		model TEXT, usage TEXT, runId TEXT, origin TEXT, createdAt TEXT NOT NULL)`;
	if (msgCols.length && msgCols.includes("body") && !msgCols.includes("origin")) sql`ALTER TABLE messages ADD COLUMN origin TEXT`;
	sql`CREATE INDEX IF NOT EXISTS messages_thread ON messages (threadId)`;
	sql`CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, threadId TEXT NOT NULL, parentRunId TEXT, trigger TEXT NOT NULL,
		model TEXT NOT NULL, status TEXT NOT NULL, usage TEXT NOT NULL, startedAt TEXT NOT NULL, endedAt TEXT, error TEXT)`;
	sql`CREATE INDEX IF NOT EXISTS runs_parent ON runs (parentRunId)`;
	sql`CREATE TABLE IF NOT EXISTS run_events (seq INTEGER PRIMARY KEY AUTOINCREMENT, runId TEXT NOT NULL, type TEXT NOT NULL,
		data TEXT NOT NULL, at TEXT NOT NULL)`;
	sql`CREATE INDEX IF NOT EXISTS run_events_run ON run_events (runId)`;
	sql`CREATE TABLE IF NOT EXISTS approvals (approvalId TEXT PRIMARY KEY, toolCallId TEXT NOT NULL, runId TEXT NOT NULL,
		threadId TEXT NOT NULL, tool TEXT NOT NULL, args TEXT NOT NULL, status TEXT NOT NULL, output TEXT)`;
	sql`CREATE INDEX IF NOT EXISTS approvals_thread ON approvals (threadId, toolCallId)`;
}

interface MessageRow {
	id: string;
	threadId: string;
	body: string;
	model: string | null;
	usage: string | null;
	runId: string | null;
	origin: string | null;
	createdAt: string;
}

const toMessage = (r: MessageRow): StoredMessage => ({
	id: r.id,
	threadId: r.threadId,
	message: JSON.parse(r.body),
	...(r.model ? { model: r.model } : {}),
	...(r.usage ? { usage: JSON.parse(r.usage) } : {}),
	...(r.runId ? { runId: r.runId } : {}),
	...(r.origin === "schedule" || r.origin === "email" ? { origin: r.origin } : {}),
	createdAt: r.createdAt,
});

interface ApprovalRow {
	approvalId: string;
	toolCallId: string;
	runId: string;
	threadId: string;
	tool: string;
	args: string;
	status: ApprovalStatus;
	output: string | null;
}

const toApproval = (r: ApprovalRow): ApprovalRecord => ({
	approvalId: r.approvalId,
	toolCallId: r.toolCallId,
	runId: r.runId,
	threadId: r.threadId,
	tool: r.tool,
	args: JSON.parse(r.args),
	status: r.status,
	...(r.output != null ? { output: r.output } : {}),
});

export function sqlThreadStore(sql: Sql, now: () => string = () => new Date().toISOString()): ThreadStore {
	return {
		append(m) {
			sql`INSERT INTO messages (id, threadId, role, body, model, usage, runId, origin, createdAt)
				VALUES (${m.id}, ${m.threadId}, ${m.message.role}, ${JSON.stringify(m.message)}, ${m.model ?? null},
				${m.usage ? JSON.stringify(m.usage) : null}, ${m.runId ?? null}, ${m.origin ?? null}, ${m.createdAt})`;
		},
		history(threadId, limit) {
			return sql<MessageRow>`SELECT id, threadId, body, model, usage, runId, origin, createdAt FROM messages
				WHERE threadId = ${threadId} ORDER BY rowid DESC LIMIT ${limit}`
				.reverse()
				.map(toMessage);
		},
		saveRun(r) {
			sql`INSERT INTO runs (id, threadId, parentRunId, trigger, model, status, usage, startedAt, endedAt, error)
				VALUES (${r.id}, ${r.threadId}, ${r.parentRunId ?? null}, ${r.trigger}, ${r.model}, ${r.status}, ${JSON.stringify(r.usage)},
				${r.startedAt}, ${r.endedAt ?? null}, ${r.error ?? null})
				ON CONFLICT (id) DO UPDATE SET model = excluded.model, status = excluded.status, usage = excluded.usage,
				endedAt = excluded.endedAt, error = excluded.error`;
		},
		recordEvent(e) {
			const { type, runId, ...data } = e;
			const [row] = sql<{ seq: number }>`INSERT INTO run_events (runId, type, data, at)
				VALUES (${runId}, ${type}, ${JSON.stringify(data)}, ${now()}) RETURNING seq`;
			return row?.seq ?? 0;
		},
		approval(approvalId) {
			const [row] = sql<ApprovalRow>`SELECT * FROM approvals WHERE approvalId = ${approvalId}`;
			return row ? toApproval(row) : undefined;
		},
		approvalForCall(threadId, toolCallId) {
			const [row] = sql<ApprovalRow>`SELECT * FROM approvals WHERE threadId = ${threadId} AND toolCallId = ${toolCallId}
				ORDER BY rowid DESC LIMIT 1`;
			return row ? toApproval(row) : undefined;
		},
		saveApproval(a) {
			sql`INSERT INTO approvals (approvalId, toolCallId, runId, threadId, tool, args, status, output)
				VALUES (${a.approvalId}, ${a.toolCallId}, ${a.runId}, ${a.threadId}, ${a.tool}, ${JSON.stringify(a.args ?? null)},
				${a.status}, ${a.output ?? null})
				ON CONFLICT (approvalId) DO UPDATE SET status = excluded.status, output = excluded.output`;
		},
		pendingApprovals(threadId) {
			return sql<ApprovalRow>`SELECT * FROM approvals WHERE threadId = ${threadId} AND status = 'pending' ORDER BY rowid`.map(toApproval);
		},
		approvalStates(threadId) {
			const rows = sql<{ approvalId: string; status: ApprovalStatus }>`SELECT approvalId, status FROM approvals WHERE threadId = ${threadId}`;
			return new Map(rows.map((r) => [r.approvalId, r.status]));
		},
	};
}

export interface StoredEvent {
	seq: number;
	at: string;
	event: RunEvent;
}

interface EventRow {
	seq: number;
	runId: string;
	type: RunEvent["type"];
	data: string;
	at: string;
}

const toEvent = (r: EventRow): StoredEvent => ({ seq: r.seq, at: r.at, event: { type: r.type, runId: r.runId, ...JSON.parse(r.data) } as RunEvent });

interface RunRow {
	id: string;
	threadId: string;
	parentRunId: string | null;
	trigger: RunRecord["trigger"];
	model: string;
	status: RunRecord["status"];
	usage: string;
	startedAt: string;
	endedAt: string | null;
	error: string | null;
}

const toRun = (r: RunRow): RunRecord => ({
	id: r.id,
	threadId: r.threadId,
	trigger: r.trigger,
	model: r.model,
	status: r.status,
	usage: JSON.parse(r.usage),
	startedAt: r.startedAt,
	...(r.parentRunId ? { parentRunId: r.parentRunId } : {}),
	...(r.endedAt ? { endedAt: r.endedAt } : {}),
	...(r.error ? { error: r.error } : {}),
});

/** Read side for logs and reconnects. Not part of ThreadStore: the loop never reads its own log. */
export function sqlRunLog(sql: Sql) {
	return {
		/** Everything after `seq`, so a reconnecting client misses nothing. */
		eventsAfter(seq: number, limit = 500): StoredEvent[] {
			return sql<EventRow>`SELECT seq, runId, type, data, at FROM run_events WHERE seq > ${seq} ORDER BY seq LIMIT ${limit}`.map(toEvent);
		},
		lastSeq(): number {
			return sql<{ seq: number | null }>`SELECT MAX(seq) AS seq FROM run_events`[0]?.seq ?? 0;
		},
		/** A run and every helper under it, newest runs first for the list. */
		runs(limit = 30): (RunRecord & { helpers: RunRecord[] })[] {
			const roots = sql<RunRow>`SELECT * FROM runs WHERE parentRunId IS NULL ORDER BY rowid DESC LIMIT ${limit}`.map(toRun);
			return roots.map((run) => ({ ...run, helpers: this.children(run.id) }));
		},
		children(runId: string): RunRecord[] {
			return sql<RunRow>`SELECT * FROM runs WHERE parentRunId = ${runId} ORDER BY rowid`.map(toRun);
		},
		/** The timeline of one run including its helpers' events, in order. */
		timeline(runId: string): StoredEvent[] {
			return sql<EventRow>`SELECT seq, runId, type, data, at FROM run_events
				WHERE runId = ${runId} OR runId IN (SELECT id FROM runs WHERE parentRunId = ${runId}) ORDER BY seq`.map(toEvent);
		},
		/** The raw messages a run added (tool calls and results included), for evals and debugging. */
		transcript(runId: string): StoredMessage[] {
			return sql<MessageRow>`SELECT id, threadId, body, model, usage, runId, origin, createdAt FROM messages
				WHERE runId = ${runId} ORDER BY rowid`.map(toMessage);
		},
		/** Decisions and what they let happen, newest first: verdicts, approvals, and tool outcomes. */
		audit(limit = 200): StoredEvent[] {
			return sql<EventRow>`SELECT seq, runId, type, data, at FROM run_events
				WHERE type IN ('permission.decided', 'approval.requested', 'approval.resolved', 'tool.end', 'action.finished')
				ORDER BY seq DESC LIMIT ${limit}`.map(toEvent);
		},
		/** After a restart nothing is running; say so instead of showing a run that never ends. */
		failInterrupted(at: string): void {
			sql`UPDATE runs SET status = 'failed', error = 'Interrupted by a restart.', endedAt = ${at} WHERE status = 'running'`;
		},
	};
}
