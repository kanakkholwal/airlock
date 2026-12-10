import type { Card, RunEvent, RunStatus, Trigger } from "../contracts/events";
import type { Usage } from "../contracts/model";
import shared from "../generated/events.json";
import type { Effect, Target } from "./permissions";

const SUBJECT_KEYS = shared.subjectKeys.keys;
const CLIP = 300;

export const clipText = (s: string, max = CLIP) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** The first argument in events.json's `subjectKeys` that is set, for tools that do not say what they touch. */
export function subjectOf(args: unknown): string | undefined {
	if (!args || typeof args !== "object") return undefined;
	for (const key of SUBJECT_KEYS) {
		const v = (args as Record<string, unknown>)[key];
		if (typeof v === "string" && v.trim()) return v;
		if (typeof v === "number") return String(v);
	}
	return undefined;
}

/** What a call touched, as one line: the declared target first, else the call's own arguments. */
export function targetText(target: Target | undefined, args: unknown): string | undefined {
	const t = target?.url ?? target?.query ?? target?.path ?? target?.recipient ?? subjectOf(args);
	return t ? clipText(t) : undefined;
}

/** From the activity rules, plus `asked` and `blocked` for calls a permission check paused or stopped. */
export type StepKind = "searched" | "read" | "opened" | "changed" | "sent" | "delegated" | "used" | "asked" | "blocked";

type Rule = { effect?: string; targetIs?: "url"; kind: string };
const RULES = shared.activity.rules as Rule[];

const isUrl = (s: string | undefined) => !!s && /^https?:\/\//i.test(s);

/** events.json's `activity` rules, first match wins: how the inspector names a step. */
export function stepKind(effect: Effect, target: string | undefined): StepKind {
	const rule = RULES.find((r) => (!r.effect || r.effect === effect) && (!r.targetIs || isUrl(target)));
	return (rule?.kind ?? "used") as StepKind;
}

export interface Step {
	seq: number;
	at: string;
	kind: StepKind;
	/** The model call that made it, from 0. */
	step?: number;
	callId?: string;
	tool: string;
	/** Absent on `asked` and `blocked` steps, which never started. */
	effect?: Effect;
	target?: string;
	args?: string;
	/** Set once the call ended. */
	ok?: boolean;
	ms?: number;
	preview?: string;
	card?: Card;
	/** For `asked` steps: the approval to answer, the call's full arguments, and how it was decided. */
	approvalId?: string;
	request?: unknown;
	resolution?: "approved" | "rejected" | "expired";
}

/** Where an agent's time and tokens went, for the inspector and usage views. */
export interface AgentStats {
	modelCalls: number;
	modelMs: number;
	toolMs: number;
	/** Wait for the first token of the agent's first model call. */
	firstTokenMs?: number;
	tokens: number;
}

export interface AgentActivity {
	runId: string;
	parentRunId?: string;
	agent: string;
	/** For helpers: what the parent asked it to do. */
	task?: string;
	trigger?: Trigger;
	model?: string;
	status: RunStatus | "running";
	usage?: Usage;
	startedAt?: string;
	endedAt?: string;
	stats: AgentStats;
	steps: Step[];
	helpers: AgentActivity[];
}

type Stored = { seq: number; at: string; event: RunEvent };

/**
 * One run and its helpers as a tree of agents, each with the steps it took. Built only from the
 * event log, so the desktop can build the same view from the same events.
 */
export function buildActivity(rootRunId: string, events: readonly Stored[]): AgentActivity | null {
	const agents = new Map<string, AgentActivity>();
	const tasks = new Map<string, string>();
	const steps = new Map<string, Step>();
	const asked = new Map<string, Step>();
	for (const { seq, at, event: e } of events) {
		if (e.type === "agent.spawn") tasks.set(e.childRunId, e.task);
		if (e.type === "run.start") {
			agents.set(e.runId, {
				runId: e.runId,
				agent: e.agent,
				trigger: e.trigger,
				model: e.model,
				status: "running",
				startedAt: at,
				stats: { modelCalls: 0, modelMs: 0, toolMs: 0, tokens: 0 },
				steps: [],
				helpers: [],
				...(e.parentRunId ? { parentRunId: e.parentRunId } : {}),
			});
			continue;
		}
		const agent = agents.get(e.runId);
		if (!agent) continue;
		if (e.type === "run.end") {
			Object.assign(agent, { status: e.status, usage: e.usage, endedAt: at });
			agent.stats.tokens = e.usage.input + e.usage.output;
		}
		if (e.type === "model.end") {
			agent.stats.modelMs += e.ms;
			if (e.step !== undefined) agent.stats.modelCalls += 1;
			if (e.ttftMs !== undefined) agent.stats.firstTokenMs ??= e.ttftMs;
		}
		if (e.type === "tool.start") {
			const step: Step = {
				seq,
				at,
				kind: stepKind(e.effect, e.target),
				callId: e.callId,
				tool: e.tool,
				effect: e.effect,
				...(e.step === undefined ? {} : { step: e.step }),
				...(e.target ? { target: e.target } : {}),
				...(e.args ? { args: e.args } : {}),
			};
			steps.set(e.callId, step);
			agent.steps.push(step);
		}
		if (e.type === "tool.end") {
			agent.stats.toolMs += e.ms;
			Object.assign(steps.get(e.callId) ?? {}, { ok: e.ok, ms: e.ms, ...(e.preview ? { preview: e.preview } : {}), ...(e.card ? { card: e.card } : {}) });
		}
		// "ask" verdicts show up as approval requests, which carry the call id; only refusals are shown here.
		if (e.type === "permission.decided" && e.decision === "deny") {
			agent.steps.push({ seq, at, kind: "blocked", tool: e.tool, preview: e.reason, ...(e.target ? { target: e.target } : {}) });
		}
		if (e.type === "approval.requested") {
			const step: Step = {
				seq,
				at,
				kind: "asked",
				callId: e.callId,
				approvalId: e.approvalId,
				tool: e.tool,
				args: clipText(JSON.stringify(e.args ?? null), 500),
				request: e.args ?? {},
			};
			asked.set(e.callId, step);
			agent.steps.push(step);
		}
		if (e.type === "approval.resolved") {
			const step = asked.get(e.callId);
			if (step) step.resolution = e.decision;
		}
	}
	for (const agent of agents.values()) {
		const task = tasks.get(agent.runId);
		if (task) agent.task = task;
		const parent = agent.parentRunId ? agents.get(agent.parentRunId) : undefined;
		if (parent && agent.runId !== rootRunId) parent.helpers.push(agent);
	}
	return agents.get(rootRunId) ?? null;
}
