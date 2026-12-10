// The run activity shape from `GET /api/agents/:name/runs/:runId/activity` (apps/cloud
// src/harness/activity.ts). Cards and step kinds follow packages/catalog/harness/events.json.

export type StepKind = "searched" | "read" | "opened" | "changed" | "sent" | "delegated" | "used" | "asked" | "blocked";

export type RunStatus = "running" | "done" | "waiting" | "failed" | "budget" | "turns" | "cancelled" | "skipped";

export type Card =
	| { kind: "search"; query: string; results: { title: string; url: string }[] }
	| { kind: "page"; url: string; title?: string; chars: number }
	| { kind: "pages"; site: string; urls: string[] }
	| { kind: "message"; to: string; subject: string }
	| { kind: "note"; text: string }
	| { kind: "diff"; path: string; patch: string; added: number; removed: number };

export interface Usage {
	input: number;
	output: number;
	cachedInput: number;
	reasoning: number;
	costUsd: number;
}

export interface Step {
	seq: number;
	at: string;
	kind: StepKind;
	step?: number;
	callId?: string;
	tool: string;
	effect?: string;
	target?: string;
	args?: string;
	ok?: boolean;
	ms?: number;
	preview?: string;
	card?: Card;
	/** For `asked` steps: the approval to answer and the call's full arguments. */
	approvalId?: string;
	request?: unknown;
	resolution?: "approved" | "rejected" | "expired";
}

export interface AgentStats {
	modelCalls: number;
	modelMs: number;
	toolMs: number;
	firstTokenMs?: number;
	tokens: number;
}

export interface AgentActivity {
	runId: string;
	parentRunId?: string;
	agent: string;
	task?: string;
	trigger?: string;
	model?: string;
	status: RunStatus;
	usage?: Usage;
	startedAt?: string;
	endedAt?: string;
	stats: AgentStats;
	steps: Step[];
	helpers: AgentActivity[];
}

/** A run as the runs list shows it (cloud `GET /runs`, desktop `runs_list`). */
export interface RunSummary {
	id: string;
	trigger: "chat" | "email" | "approval" | "schedule" | "delegate";
	model: string;
	status: RunStatus;
	usage: { input: number; output: number; costUsd: number };
	startedAt: string;
	endedAt?: string;
	error?: string;
	helpers: { id: string }[];
}

/**
 * Where the screens get runs: the web app reads apps/cloud over HTTP, the desktop asks its Rust
 * backend. Everything else about the screens is shared.
 */
export interface RunSource {
	list(): Promise<RunSummary[]>;
	activity(runId: string): Promise<AgentActivity>;
	/** Answers an approval; returns the run to show next when it is not the current one. */
	decide(approvalId: string, approve: boolean): Promise<{ next?: string }>;
	/** Deletes finished runs and their steps; chats stay. Without it, the list offers no clearing. */
	clear?(): Promise<void>;
}
