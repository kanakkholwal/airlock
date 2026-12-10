import shared from "../generated/events.json";
import type { Effect } from "../harness/permissions";
import type { Usage } from "./model";

export type RunStatus = "done" | "waiting" | "failed" | "budget" | "turns" | "cancelled" | "skipped";
export type Trigger = "chat" | "email" | "approval" | "schedule" | "delegate";

/** A tool result in a shape the inspector can draw (`cards` in events.json). The model sees only text. */
export type Card =
	| { kind: "search"; query: string; results: { title: string; url: string }[] }
	| { kind: "page"; url: string; title?: string; chars: number }
	| { kind: "pages"; site: string; urls: string[] }
	| { kind: "message"; to: string; subject: string }
	| { kind: "note"; text: string }
	| { kind: "diff"; path: string; patch: string; added: number; removed: number };

/**
 * One stream feeds the live UI, the stored run timeline and later the audit log. Helper runs carry
 * `parentRunId`, so a client can draw the run as a tree.
 */
export type RunEvent =
	| { type: "run.start"; runId: string; threadId: string; agent: string; trigger: Trigger; model: string; parentRunId?: string }
	| { type: "context.built"; runId: string; tokens: number; messages: number; trimmed: number }
	| { type: "model.start"; runId: string; model: string; attempt: number; step?: number }
	| { type: "model.delta"; runId: string; kind: "text" | "reasoning"; text: string }
	| { type: "model.end"; runId: string; model: string; usage: Usage; ms: number; finish: string; step?: number; ttftMs?: number }
	| { type: "model.fallback"; runId: string; from: string; to: string; reason: string }
	| { type: "tool.start"; runId: string; callId: string; tool: string; effect: Effect; target?: string; args?: string; step?: number }
	| { type: "tool.end"; runId: string; callId: string; tool: string; ok: boolean; ms: number; bytes: number; preview?: string; card?: Card }
	| { type: "agent.spawn"; runId: string; childRunId: string; task: string }
	| { type: "action.finished"; runId: string; action: "webhook" | "email"; target: string; ok: boolean; status?: number; error?: string }
	| { type: "permission.decided"; runId: string; tool: string; decision: "allow" | "ask" | "deny"; rule: string; reason: string; target?: string }
	| { type: "approval.requested"; runId: string; approvalId: string; callId: string; tool: string; args: unknown }
	| { type: "approval.resolved"; runId: string; approvalId: string; callId: string; tool: string; decision: "approved" | "rejected" | "expired" }
	| { type: "run.end"; runId: string; status: RunStatus; usage: Usage; error?: string };

export type EventSink = (event: RunEvent) => void;

type EventInfo = { fields: Record<string, string>; live?: boolean; audit?: boolean };
// Fails to compile when packages/catalog/harness/events.json and RunEvent list different types.
const TYPES: Record<RunEvent["type"], EventInfo> = shared.types satisfies Record<RunEvent["type"], EventInfo>;
const _noExtraTypes: Record<keyof typeof shared.types, true> = {} as Record<RunEvent["type"], true>;
// Same two-way check for card kinds.
const _cards: Record<Card["kind"], unknown> = shared.cards.kinds satisfies Record<Card["kind"], unknown>;
const _noExtraCards: Record<keyof typeof shared.cards.kinds, true> = {} as Record<Card["kind"], true>;

/** Live only (`live` in events.json): the finished message holds the text, so tokens are not stored. */
export const isEphemeral = (e: RunEvent) => TYPES[e.type].live === true;

/** Event types the audit trail keeps (`audit` in events.json). */
export const AUDIT_TYPES = (Object.keys(TYPES) as RunEvent["type"][]).filter((t) => TYPES[t].audit);
