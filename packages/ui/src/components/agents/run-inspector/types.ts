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
