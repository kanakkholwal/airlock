import type { JSONSchema7 } from "@ai-sdk/provider";
import { type LanguageModelUsage, type ModelMessage, type StopCondition, type TextStreamPart, type ToolApprovalStatus, type ToolCallRepairFunction, type ToolSet, generateText, isStepCount, jsonSchema, streamText, tool } from "ai";
import type { z } from "zod";
import type { EventSink, RunStatus, Trigger } from "../contracts/events";
import { type StoredMessage, textOf } from "../contracts/message";
import { addUsage, type CatalogEntry, priced, type Usage, ZERO_USAGE } from "../contracts/model";
import type { McpTools, MemoryStore, RunRecord, ThreadStore } from "../ports";
import { clipText, targetText } from "./activity";
import { chatPrompt, closeDanglingCalls, fitHistory, wrapToolOutput } from "./context";
import type { Decision, Harness } from "./harness";
import { helperSpec, type SubResult, type SubTask } from "./helpers";
import { type Effect, effectFromHints, judge, type Target } from "./permissions";
import { Carded, type Tool, type ToolContext } from "./plugin";
import { entryFor, type ModelHub, resolve, type Route, routeModel } from "./router";
import type { AgentSpec } from "./spec";

/** Opt-in capability for tools from connected MCP servers. */
export const MCP_CAPABILITY = "mcp";

/** Same cap as the desktop agent, so a page dump cannot eat the context window. */
const MAX_TOOL_OUTPUT = 8_000;

export interface TurnDeps {
	/** The person the agent belongs to, for tools that act on their behalf (email them). */
	ownerId?: string;
	/** Notes and chat summaries; absent where nothing persists (some tests). */
	memory?: MemoryStore;
	/** Tools from MCP servers connected to this agent. */
	mcp?: McpTools;
	models: ModelHub;
	gate: Harness;
	store: ThreadStore;
	emit: EventSink;
	env: Env;
	newId(): string;
	now(): string;
}

export interface TurnResult {
	runId: string;
	status: RunStatus;
	/** The model the run started on ("" if none could be chosen). */
	model: string;
	/** Messages this run added, oldest first. */
	added: StoredMessage[];
	usage: Usage;
	error?: string;
}

export interface RunOptions {
	/** Set by the caller when it must name the run before it starts (helpers, for `agent.spawn`). */
	runId?: string;
	parentRunId?: string;
	signal?: AbortSignal;
	/** Tools not offered this run, e.g. one the person just rejected; models ask again otherwise. */
	withhold?: readonly string[];
}

export class NotPendingError extends Error {
	name = "NotPendingError";
}

/** Stored as the agent's own words, so the person sees why it stopped and it survives a reload. */
const STOP_NOTES: Partial<Record<RunStatus, string>> = {
	budget: "I stopped because this run reached its cost limit. Ask again to continue.",
	turns: "I stopped after the most steps one run may take. Ask again to continue.",
};

function toUsage(entry: CatalogEntry | undefined, u: LanguageModelUsage): Usage {
	const input = u.inputTokens ?? 0;
	const output = u.outputTokens ?? 0;
	return {
		input,
		output,
		cachedInput: u.inputTokenDetails?.cacheReadTokens ?? 0,
		reasoning: u.outputTokenDetails?.reasoningTokens ?? 0,
		costUsd: entry ? priced(entry, input, output) : 0,
	};
}

const clip = (out: unknown) => {
	const text = typeof out === "string" ? out : (JSON.stringify(out) ?? "");
	return text.length > MAX_TOOL_OUTPUT ? `${text.slice(0, MAX_TOOL_OUTPUT)}\n[cut at ${MAX_TOOL_OUTPUT} characters]` : text;
};

function append(deps: TurnDeps, threadId: string, message: ModelMessage, extra: Partial<StoredMessage> = {}): StoredMessage {
	const m: StoredMessage = { id: deps.newId(), threadId, message, createdAt: deps.now(), ...extra };
	deps.store.append(m);
	return m;
}

interface RunScope {
	spec: AgentSpec;
	runId: string;
	threadId: string;
	signal?: AbortSignal;
	budgetLeft(): number;
	/** Cost spent outside the agent's own steps: helpers and `ask`. */
	addCost(u: Usage): void;
	/** A helper: nobody can answer an approval request during this run. */
	unattended: boolean;
	/** The model call in progress: its number from 0, when it began, when its first token came. */
	step: { n?: number; startedAt: number; firstToken?: number };
}

function model(deps: TurnDeps, scope: RunScope, route: Route) {
	const { runId } = scope;
	return routeModel(deps.models, route, { metadata: { runId, agent: scope.spec.name }, affinity: `${scope.spec.name}:${scope.threadId}` }, {
		onAttempt: (ref, attempt) => deps.emit({ type: "model.start", runId, model: ref, attempt, ...(scope.step.n === undefined ? {} : { step: scope.step.n }) }),
		onFallback: (from, to, reason) => deps.emit({ type: "model.fallback", runId, from, to, reason }),
	});
}

async function pool<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
	const out: R[] = new Array(items.length);
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const i = next++;
			out[i] = await fn(items[i] as T);
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	return out;
}

/** Decision (architecture): a local server answers one request at a time, so local helpers take turns. */
function helperParallelism(deps: TurnDeps, spec: AgentSpec): number {
	try {
		const { primary } = resolve(deps.models, { ref: spec.helpers.model, tier: spec.helpers.tier });
		return primary.local ? 1 : spec.helpers.maxParallel;
	} catch {
		return spec.helpers.maxParallel;
	}
}

/** Each helper gets an equal share of what the parent has left, and an equal share of the tool output cap. */
async function spawnHelpers(deps: TurnDeps, scope: RunScope, tasks: SubTask[]): Promise<SubResult[]> {
	const share = scope.budgetLeft() / tasks.length;
	const room = Math.floor(MAX_TOOL_OUTPUT / tasks.length) - 200;
	return pool(tasks, helperParallelism(deps, scope.spec), async (task): Promise<SubResult> => {
		const runId = deps.newId();
		const threadId = `helper:${runId}`;
		let spec: AgentSpec;
		try {
			spec = helperSpec(scope.spec, deps.gate, task, share);
		} catch (e) {
			return { task: task.task, runId, status: "failed", model: "", output: `Could not start a helper: ${(e as Error).message}` };
		}
		deps.emit({ type: "agent.spawn", runId: scope.runId, childRunId: runId, task: task.task.slice(0, 200) });
		append(deps, threadId, { role: "user", content: task.task });
		const r = await runAgent(deps, spec, threadId, "delegate", { runId, parentRunId: scope.runId, signal: scope.signal });
		scope.addCost(r.usage);
		const last = r.added.findLast((m) => m.message.role === "assistant" && textOf(m.message));
		const text = last ? textOf(last.message) : (r.error ?? "The helper gave no answer.");
		return { task: task.task, runId, status: r.status, model: r.model, output: text.length > room ? `${text.slice(0, room)} [cut]` : text };
	});
}

function toolContext(deps: TurnDeps, scope: RunScope): ToolContext {
	return {
		env: deps.env,
		...(deps.ownerId ? { ownerId: deps.ownerId } : {}),
		...(deps.memory ? { memory: deps.memory } : {}),
		async ask(system, prompt) {
			const route = resolve(deps.models, { tier: "cheap" });
			const started = Date.now();
			const out = await generateText({ model: model(deps, scope, route), system, prompt, abortSignal: scope.signal, maxRetries: 1 });
			const usage = toUsage(entryFor(deps.models, out.response.modelId), out.usage);
			const ms = Date.now() - started;
			deps.emit({ type: "model.end", runId: scope.runId, model: out.response.modelId, usage, ms, finish: out.finishReason });
			scope.addCost(usage);
			return out.text;
		},
		spawn: (tasks) => spawnHelpers(deps, scope, tasks),
	};
}

/**
 * Decision (architecture): an approved call is marked `running` before it starts. If the DO dies
 * mid-call, the replayed approval finds `running` and refuses, so an outbound action never runs twice.
 */
/** A call as the run log shows it: which tool, what kind of action, and what it touched. */
interface Call {
	tool: string;
	effect: Effect;
	target?: string;
	args: unknown;
}

async function guarded(deps: TurnDeps, scope: RunScope, call: Call, toolCallId: string, run: () => Promise<unknown>): Promise<string> {
	const { tool } = call;
	const approval = deps.store.approvalForCall(scope.threadId, toolCallId);
	if (approval?.status === "running") throw new Error("This call was interrupted and is not retried, so it cannot run twice.");
	if (approval?.status === "done") return approval.output ?? "";
	if (approval) deps.store.saveApproval({ ...approval, status: "running" });
	const args = call.args === undefined ? undefined : clipText(JSON.stringify(call.args), 500);
	const step = scope.step.n === undefined ? {} : { step: scope.step.n };
	deps.emit({ type: "tool.start", runId: scope.runId, callId: toolCallId, tool, effect: call.effect, ...(call.target ? { target: call.target } : {}), ...(args ? { args } : {}), ...step });
	const started = Date.now();
	try {
		const raw = await run();
		const card = raw instanceof Carded ? raw.card : undefined;
		const text = clip(raw instanceof Carded ? raw.text : raw);
		if (approval) deps.store.saveApproval({ ...approval, status: "done", output: text });
		const ms = Date.now() - started;
		deps.emit({ type: "tool.end", runId: scope.runId, callId: toolCallId, tool, ok: true, ms, bytes: text.length, preview: clipText(text), ...(card ? { card } : {}) });
		return text;
	} catch (e) {
		const message = (e as Error).message;
		if (approval) deps.store.saveApproval({ ...approval, status: "failed", output: message });
		deps.emit({ type: "tool.end", runId: scope.runId, callId: toolCallId, tool, ok: false, ms: Date.now() - started, bytes: 0, preview: clipText(message) });
		throw e;
	}
}

/** Models send `""` or `null` for an optional field they mean to leave out; treat both as absent. */
export function dropEmpty(value: unknown): unknown {
	if (!value || typeof value !== "object" || Array.isArray(value)) return value;
	return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== "" && v !== null));
}

/**
 * The SDK's repair hook, run only when a call fails validation: a near-miss name (`web_search.call`,
 * `Web_Search`) and empty optional fields are fixed without spending a round trip on the model.
 */
function repairCall(params: ReadonlyMap<string, z.ZodType>): ToolCallRepairFunction<ToolSet> {
	return async ({ toolCall }) => {
		const wanted = toolCall.toolName.replace(/^functions\./, "").replace(/\.call$/, "").toLowerCase();
		const name = [...params.keys()].find((n) => n.toLowerCase() === wanted);
		const schema = name ? params.get(name) : undefined;
		if (!name || !schema) return null;
		let raw: unknown;
		try {
			raw = JSON.parse(toolCall.input || "{}");
		} catch {
			return name === toolCall.toolName ? null : { ...toolCall, toolName: name };
		}
		const parsed = schema.safeParse(dropEmpty(raw));
		return { ...toolCall, toolName: name, input: JSON.stringify(parsed.success ? parsed.data : raw) };
	};
}

const STATUS = { allow: "approved", ask: "user-approval", deny: "denied", missing: "denied" } as const;

/**
 * Judges a call with its real arguments just before it runs, through the SDK's per-tool approval
 * hook, and logs the verdict. Helpers have no one to ask, so their "ask" becomes "deny".
 */
function approvalFor(deps: TurnDeps, scope: RunScope, tool: string, decide: (input: unknown) => Decision = (input) => deps.gate.decide(scope.spec, tool, input)) {
	return (input: unknown): ToolApprovalStatus => {
		const verdict = decide(input);
		const unattended = scope.unattended && verdict.kind === "ask";
		const kind = unattended ? "deny" : verdict.kind;
		const reason = unattended ? `${verdict.reason} Helpers cannot ask, so it was not run.` : verdict.reason;
		deps.emit({
			type: "permission.decided",
			runId: scope.runId,
			tool,
			decision: kind === "missing" ? "deny" : kind,
			rule: verdict.rule,
			reason,
			...("target" in verdict && verdict.target ? { target: verdict.target } : {}),
		});
		return kind === "allow" ? "not-applicable" : { type: STATUS[kind], reason };
	};
}

/** The tool's own target, from arguments the SDK already checked against its schema. */
function targetOf(t: Tool, input: unknown): Target | undefined {
	try {
		return t.target?.(input as never);
	} catch {
		return undefined;
	}
}

/** The spec's tools in AI SDK form, plus the approval policy the SDK enforces. Absent tools stay absent. */
function toolsFor(deps: TurnDeps, scope: RunScope) {
	const ctx = toolContext(deps, scope);
	const tools: ToolSet = {};
	const approval: Record<string, ReturnType<typeof approvalFor>> = {};
	for (const t of deps.gate.toolsFor(scope.spec)) {
		tools[t.name] = tool({
			description: t.description,
			inputSchema: t.parameters,
			execute: (input: unknown, { toolCallId }: { toolCallId: string }) =>
				guarded(deps, scope, { tool: t.name, effect: t.effect, target: targetText(targetOf(t, input), input), args: input }, toolCallId, () =>
					deps.gate.execute(scope.spec, ctx, t.name, input),
				),
			toModelOutput: ({ output }: { output: unknown }) => ({ type: "text" as const, value: wrapToolOutput(t.name, String(output)) }),
		});
		approval[t.name] = approvalFor(deps, scope, t.name);
	}
	if (deps.mcp && scope.spec.capabilities.includes(MCP_CAPABILITY)) addMcpTools(deps, deps.mcp, scope, tools, approval);
	return { tools, approval };
}

/** A server's JSON Schema without meta keys (`$schema`, `$id`), which some Workers AI models choke on. */
function modelSchema(schema: Record<string, unknown>): JSONSchema7 {
	const { $schema: _schema, $id: _id, ...rest } = schema;
	return rest as JSONSchema7;
}

/** `mcp_<server>_<tool>`, within the 64 characters and the character set providers accept for tool names. */
export const mcpToolName = (serverId: string, name: string) => `mcp_${serverId}_${name}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);

/**
 * Decision (architecture): MCP tools pass the same gate as built-in ones: the agent's level judges
 * the effect the server's hints imply, the call is logged, guarded and its output marked as outside data.
 */
function addMcpTools(deps: TurnDeps, mcp: McpTools, scope: RunScope, tools: ToolSet, approval: Record<string, ReturnType<typeof approvalFor>>) {
	for (const t of mcp.tools) {
		const name = mcpToolName(t.serverId, t.name);
		if (tools[name]) continue;
		const effect = effectFromHints(t.annotations);
		tools[name] = tool({
			description: (t.description ?? t.name).slice(0, 1000),
			inputSchema: jsonSchema(modelSchema(t.inputSchema)),
			execute: (input: unknown, { toolCallId, abortSignal }: { toolCallId: string; abortSignal?: AbortSignal }) =>
				guarded(deps, scope, { tool: name, effect, target: targetText(undefined, input), args: input }, toolCallId, () =>
					mcp.call(t.serverId, t.name, input, abortSignal),
				),
			toModelOutput: ({ output }: { output: unknown }) => ({ type: "text" as const, value: wrapToolOutput(name, String(output)) }),
		});
		approval[name] = approvalFor(deps, scope, name, () =>
			judge({ level: scope.spec.permission, effect, setting: scope.spec.approval[name], web: scope.spec.web }),
		);
	}
}

/** Steps priced by the catalog ref each response carries (set by the fallback chain). */
function stepsCost(models: ModelHub, steps: readonly { usage: LanguageModelUsage; response: { modelId: string } }[]): number {
	return steps.reduce((n, s) => n + toUsage(entryFor(models, s.response.modelId), s.usage).costUsd, 0);
}

interface StreamOutcome {
	stoppedBy?: string;
	aborted: boolean;
	error?: string;
	lastModel: string;
}

function statusOf(outcome: StreamOutcome, overBudget: boolean): RunStatus {
	if (outcome.stoppedBy === "approval") return "waiting";
	if (outcome.stoppedBy === "stop-condition") return overBudget ? "budget" : "turns";
	return outcome.aborted ? "cancelled" : "done";
}

/** Turns the SDK's stream into our events and approval records; the run's bookkeeping stays in `runAgent`. */
async function followStream(
	deps: TurnDeps,
	scope: RunScope,
	firstModel: string,
	parts: AsyncIterable<TextStreamPart<ToolSet>>,
	onStepUsage: (usage: Usage) => void,
): Promise<StreamOutcome> {
	const { runId, threadId } = scope;
	const out: StreamOutcome = { aborted: false, lastModel: firstModel };
	for await (const part of parts) {
		switch (part.type) {
			case "text-delta":
			case "reasoning-delta":
				scope.step.firstToken ??= Date.now();
				deps.emit({ type: "model.delta", runId, kind: part.type === "text-delta" ? "text" : "reasoning", text: part.text });
				break;
			case "tool-input-start":
				scope.step.firstToken ??= Date.now();
				break;
			case "tool-approval-request":
				if (part.isAutomatic) break;
				deps.store.saveApproval({
					approvalId: part.approvalId,
					toolCallId: part.toolCall.toolCallId,
					runId,
					threadId,
					tool: part.toolCall.toolName,
					args: part.toolCall.input,
					status: "pending",
				});
				deps.emit({
					type: "approval.requested",
					runId,
					approvalId: part.approvalId,
					callId: part.toolCall.toolCallId,
					tool: part.toolCall.toolName,
					args: part.toolCall.input,
				});
				break;
			case "tool-output-denied":
				deps.emit({ type: "tool.end", runId, callId: part.toolCallId, tool: part.toolName, ok: false, ms: 0, bytes: 0 });
				break;
			case "finish-step": {
				out.lastModel = part.response.modelId || out.lastModel;
				const usage = toUsage(entryFor(deps.models, out.lastModel), part.usage);
				onStepUsage(usage);
				const { n, startedAt, firstToken } = scope.step;
				deps.emit({
					type: "model.end",
					runId,
					model: out.lastModel,
					usage,
					ms: Date.now() - startedAt,
					finish: part.finishReason,
					...(n === undefined ? {} : { step: n }),
					...(firstToken ? { ttftMs: firstToken - startedAt } : {}),
				});
				break;
			}
			case "finish":
				out.stoppedBy = part.stoppedBy;
				break;
			case "abort":
				out.aborted = true;
				break;
			case "error":
				out.error = part.error instanceof Error ? part.error.message : String(part.error);
				break;
		}
	}
	return out;
}

/** Notes recalled per run; a few, so they inform without crowding the window. */
const RECALLED = 3;
/** Older chat kept in a summary, cut so one summary call stays cheap. */
const SUMMARY_SOURCE_CHARS = 12_000;

/**
 * Decision (architecture): chat that no longer fits is summarised once by the cheap tier and the
 * summary rides in the system prompt, instead of old turns silently vanishing. Saved notes matching
 * the latest message are recalled the same way, for agents with the memory capability.
 */
async function prepareContext(deps: TurnDeps, scope: RunScope, route: Route, toolsSize: number) {
	const { spec, threadId } = scope;
	let stored = deps.store.history(threadId, 100);
	const saved = deps.memory?.summary(threadId);
	const after = saved ? stored.findIndex((m) => m.id === saved.throughId) : -1;
	if (after >= 0) stored = stored.slice(after + 1);
	let summary = saved?.summary;

	const mcpTools = deps.mcp && spec.capabilities.includes(MCP_CAPABILITY) ? deps.mcp.tools.map((t) => ({ name: mcpToolName(t.serverId, t.name), description: t.description })) : [];
	const base = chatPrompt(spec, deps.gate, mcpTools);
	const fitted = fitHistory(base, toolsSize, stored.map((m) => m.message), route.primary);
	const dropped = stored.slice(0, fitted.keptFrom);
	const lastDropped = dropped.at(-1);
	if (deps.memory && lastDropped) {
		const text = dropped
			.map((m) => `${m.message.role}: ${textOf(m.message)}`)
			.filter((line) => !line.endsWith(": "))
			.join("\n")
			.slice(-SUMMARY_SOURCE_CHARS);
		try {
			const out = await generateText({
				model: model(deps, scope, resolve(deps.models, { tier: "cheap" })),
				system: "Summarise this earlier part of a chat in at most 8 short bullets: facts, decisions, open questions. No preamble.",
				prompt: [summary ? `Summary so far:\n${summary}` : "", `More of the chat:\n${text}`].filter(Boolean).join("\n\n"),
				maxRetries: 1,
				abortSignal: scope.signal,
			});
			summary = out.text.trim();
			scope.addCost(toUsage(entryFor(deps.models, out.response.modelId), out.usage));
			deps.memory.saveSummary(threadId, summary, lastDropped.id);
			stored = stored.slice(fitted.keptFrom);
		} catch {
			// Keep going without a new summary; fitHistory still trims to fit.
		}
	}

	const lastUser = [...stored].reverse().find((m) => m.message.role === "user");
	const notes = deps.memory && spec.capabilities.includes("memory") && lastUser ? deps.memory.recall(textOf(lastUser.message), RECALLED) : [];
	const system = [
		base,
		summary ? `Summary of the earlier conversation:\n${summary}` : "",
		notes.length ? `Notes you saved earlier (they may be out of date):\n${notes.map((n) => `- ${n.text}`).join("\n")}` : "",
	]
		.filter(Boolean)
		.join("\n\n");
	return { system, history: stored.map((m) => m.message) };
}

/** The AI SDK runs the loop; we give it tools, policy and stop rules, and turn its stream into our events. */
export async function runAgent(deps: TurnDeps, spec: AgentSpec, threadId: string, trigger: Trigger, opts: RunOptions = {}): Promise<TurnResult> {
	const runId = opts.runId ?? deps.newId();
	const added: StoredMessage[] = [];
	let extra: Usage = ZERO_USAGE;
	let stepsUsage: Usage = ZERO_USAGE;
	const total = () => addUsage(stepsUsage, extra);
	const run: RunRecord = {
		id: runId,
		threadId,
		trigger,
		model: "",
		status: "running",
		usage: ZERO_USAGE,
		startedAt: deps.now(),
		...(opts.parentRunId ? { parentRunId: opts.parentRunId } : {}),
	};
	const scope: RunScope = {
		spec,
		runId,
		threadId,
		unattended: Boolean(opts.parentRunId),
		signal: opts.signal,
		budgetLeft: () => Math.max(spec.budgetUsd - total().costUsd, 0),
		addCost: (u) => {
			extra = addUsage(extra, u);
		},
		step: { startedAt: Date.now() },
	};
	const finish = (status: RunStatus, error?: string): TurnResult => {
		const note = STOP_NOTES[status];
		if (note) added.push(append(deps, threadId, { role: "assistant", content: note }, { runId }));
		const usage = total();
		deps.store.saveRun({ ...run, status, usage, endedAt: deps.now(), ...(error ? { error } : {}) });
		deps.emit({ type: "run.end", runId, status, usage, ...(error ? { error } : {}) });
		return { runId, status, model: run.model, added, usage, ...(error ? { error } : {}) };
	};

	const { tools, approval } = toolsFor(deps, scope);
	const params = new Map(deps.gate.toolsFor(spec).map((t) => [t.name, t.parameters] as const));
	let route: Route;
	try {
		route = resolve(deps.models, { ref: spec.model, tier: spec.tier, needs: Object.keys(tools).length ? ["tools"] : [] });
	} catch (e) {
		return finish("failed", (e as Error).message);
	}
	run.model = route.primary.ref;
	deps.store.saveRun(run);
	deps.emit({ type: "run.start", runId, threadId, agent: spec.name, trigger, model: run.model, ...(opts.parentRunId ? { parentRunId: opts.parentRunId } : {}) });

	const toolsSize = JSON.stringify(deps.gate.toolDefs(spec)).length;
	const { system, history } = await prepareContext(deps, scope, route, toolsSize);
	const overBudget: StopCondition<ToolSet> = ({ steps }) => stepsCost(deps.models, steps) + extra.costUsd >= spec.budgetUsd;

	const result = streamText({
		model: model(deps, scope, route),
		system,
		messages: closeDanglingCalls(history),
		tools,
		toolApproval: approval,
		repairToolCall: repairCall(params),
		...(opts.withhold?.length ? { activeTools: Object.keys(tools).filter((t) => !opts.withhold?.includes(t)) } : {}),
		stopWhen: [isStepCount(spec.maxTurns), overBudget],
		abortSignal: opts.signal,
		maxRetries: 1,
		prepareStep: ({ messages, stepNumber }) => {
			scope.step = { n: stepNumber, startedAt: Date.now() };
			const fitted = fitHistory(system, toolsSize, messages, route.primary);
			deps.emit({ type: "context.built", runId, tokens: fitted.tokens, messages: fitted.messages.length, trimmed: fitted.trimmed });
			return { messages: fitted.messages };
		},
	});

	const outcome = await followStream(deps, scope, run.model, result.fullStream, (usage) => {
		stepsUsage = addUsage(stepsUsage, usage);
	});
	const status = statusOf(outcome, total().costUsd >= spec.budgetUsd);
	const { error, lastModel } = outcome;

	try {
		for (const message of await result.responseMessages) {
			added.push(append(deps, threadId, message, { runId, ...(message.role === "assistant" ? { model: lastModel } : {}) }));
		}
	} catch {
		// No response to keep (aborted or failed before any step finished).
	}
	if (opts.signal?.aborted) return finish("cancelled");
	if (error && !added.length) return finish("failed", error);
	return finish(status, error);
}

/** A person decided on a pending call. Once nothing else is pending, the agent continues and the SDK runs or denies it. */
export async function resolveApproval(
	deps: TurnDeps,
	spec: AgentSpec,
	threadId: string,
	approvalId: string,
	approve: boolean,
	signal?: AbortSignal,
): Promise<TurnResult | null> {
	const record = deps.store.approval(approvalId);
	if (!record || record.threadId !== threadId || record.status !== "pending") {
		throw new NotPendingError("That request is no longer waiting for a decision.");
	}
	const decision = approve ? "approved" : "rejected";
	deps.store.saveApproval({ ...record, status: decision });
	deps.emit({ type: "approval.resolved", runId: record.runId, approvalId, callId: record.toolCallId, tool: record.tool, decision });
	append(
		deps,
		threadId,
		{ role: "tool", content: [{ type: "tool-approval-response", approvalId, approved: approve, ...(approve ? {} : { reason: "The person rejected this." }) }] },
		{ runId: record.runId },
	);
	if (deps.store.pendingApprovals(threadId).length) return null;
	return runAgent(deps, spec, threadId, "approval", { signal, ...(approve ? {} : { withhold: [record.tool] }) });
}

/** A new message while calls wait: they are denied, so the history stays valid for every provider. */
export function expirePending(deps: TurnDeps, threadId: string): void {
	const pending = deps.store.pendingApprovals(threadId);
	if (!pending.length) return;
	for (const p of pending) {
		deps.store.saveApproval({ ...p, status: "expired" });
		deps.emit({ type: "approval.resolved", runId: p.runId, approvalId: p.approvalId, callId: p.toolCallId, tool: p.tool, decision: "expired" });
	}
	// The SDK reads approval responses only when they end the history, so the denial is written out too.
	const reason = "The person moved on without approving.";
	append(deps, threadId, {
		role: "tool",
		content: pending.flatMap((p) => [
			{ type: "tool-approval-response" as const, approvalId: p.approvalId, approved: false, reason },
			{ type: "tool-result" as const, toolCallId: p.toolCallId, toolName: p.tool, output: { type: "execution-denied" as const, reason } },
		]),
	});
}
