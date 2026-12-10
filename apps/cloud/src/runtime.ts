import { Agent, type Connection, type WSMessage } from "agents";
import type { AgentEmail } from "agents/email";
import { Hono } from "hono";
import PostalMime from "postal-mime";
import { z } from "zod";
import { runFinishActions } from "./adapters/finish";
import { modelsFor } from "./adapters/models";
import { agentIndex, splitAgentKey } from "./adapters/store/agent-index";
import { usageLedger } from "./adapters/store/usage-ledger";
import { migrateMemory, sqlMemoryStore } from "./adapters/store/memory-store";
import { migrate, type Sql, sqlRunLog, sqlThreadStore } from "./adapters/store/thread-store";
import { htmlToText } from "./adapters/web/providers";
import { isEphemeral, type RunEvent, type RunStatus, type Trigger } from "./contracts/events";
import type { StoredMessage } from "./contracts/message";
import { ZERO_USAGE } from "./contracts/model";
import { expirePending, MCP_CAPABILITY, NotPendingError, resolveApproval, runAgent, type TurnDeps, type TurnResult } from "./harness/agent";
import { buildActivity } from "./harness/activity";
import { actionsFor, type FinishReport } from "./harness/finish";
import { effectFromHints } from "./harness/permissions";
import { entryFor } from "./harness/router";
import { AgentSpec } from "./harness/spec";
import { SAVINGS_BASELINE, UsageTally } from "./harness/usage";
import { harness } from "./plugins";
import type { McpTools, ThreadStore } from "./ports";
import { type ChatTurn, toTurn, turns } from "./views";

const ChatRequest = z.object({ content: z.string().trim().min(1).max(4000) });
const ApprovalRequest = z.object({ approve: z.boolean() });
const RunRequest = z.object({ inSeconds: z.number().int().min(0).max(86_400).optional() });
const McpServerRequest = z.object({
	name: z.string().min(1).max(40),
	url: z.url(),
	/** For servers that take a token instead of OAuth. Stored by the SDK in this agent only. */
	headers: z.record(z.string(), z.string()).optional(),
});
const SettingsPatch = AgentSpec.pick({ permission: true, web: true, approval: true, schedule: true, budgetUsd: true, maxTurns: true, onFinish: true, plugins: true }).partial();

/** What a client may send over the socket. Chat and approvals also exist as HTTP routes. */
const ClientMessage = z.discriminatedUnion("type", [
	z.object({ type: z.literal("chat"), content: ChatRequest.shape.content }),
	z.object({ type: z.literal("approve"), approvalId: z.string().min(1), approve: z.boolean() }),
	z.object({ type: z.literal("cancel") }),
	z.object({ type: z.literal("resume"), after: z.number().int().min(0) }),
]);

/** One thread per agent for now; the schema already keys everything by thread. Helpers use `helper:<runId>`. */
const THREAD = "main";

/**
 * Server to client. `event` carries a `seq`; a client that reconnects sends `resume` with the last
 * one it saw. `delta` (live tokens) has none: the finished `message` replaces it.
 */
export type ServerMessage =
	| { type: "hello"; lastSeq: number; running: boolean }
	| { type: "event"; seq: number; at: string; event: RunEvent }
	| { type: "delta"; event: RunEvent }
	| { type: "message"; turn: ChatTurn }
	| { type: "error"; error: string };

class BusyError extends Error {
	name = "BusyError";
	constructor() {
		super("This agent is still working. Wait for it to finish or cancel it.");
	}
}

/**
 * Decision (architecture): this DO owns the agent: spec, thread, runs, helpers, tool calls. D1 keeps
 * only a read copy (agents row, last message) for the list page, written after each run. One run at
 * a time per agent, so two tabs cannot interleave a thread.
 */
const now = () => new Date().toISOString();
const newId = () => crypto.randomUUID();

export class AgentRuntime extends Agent<Env, { spec?: AgentSpec }> {
	initialState: { spec?: AgentSpec } = {};
	/** In memory on purpose: after a restart nothing is running, and onStart marks stale runs failed. */
	private active: AbortController | null = null;
	/** Whether this SQLite build has FTS5; set at start, re-checked after every wake. */
	private fts = false;

	/** Stored specs predate newer fields; parsing fills their defaults instead of handing the loop a partial spec. */
	private get spec(): AgentSpec | undefined {
		const parsed = AgentSpec.safeParse(this.state.spec);
		return parsed.success ? parsed.data : undefined;
	}

	private get db(): Sql {
		return this.sql.bind(this) as Sql;
	}

	/** The owner and agent name this DO was addressed by. */
	private get key() {
		return splitAgentKey(this.name);
	}

	/** Stored messages as chat turns, with approval states filled in. */
	private turnsOf(messages: StoredMessage[]): ChatTurn[] {
		return turns(messages, sqlThreadStore(this.db).approvalStates(THREAD));
	}

	onStart(): void {
		migrate(this.db);
		this.fts = migrateMemory(this.db);
		sqlRunLog(this.db).failInterrupted(now());
	}

	/** Our own protocol only; the SDK's state sync would leak the spec into every socket. */
	shouldSendProtocolMessages(): boolean {
		return false;
	}

	private send(msg: ServerMessage): void {
		this.broadcast(JSON.stringify(msg));
	}

	/** This agent's MCP tools, after its servers reconnect from storage (they do not survive hibernation). */
	private async mcpTools(spec: AgentSpec | undefined): Promise<McpTools | undefined> {
		if (!spec?.capabilities.includes(MCP_CAPABILITY)) return undefined;
		await this.mcp.waitForConnections({ timeout: 5000 }).catch(() => {});
		return {
			tools: this.mcp.listTools().map((t) => ({
				serverId: t.serverId,
				name: t.name,
				...(t.description ? { description: t.description } : {}),
				inputSchema: t.inputSchema as Record<string, unknown>,
				...(t.annotations ? { annotations: t.annotations } : {}),
			})),
			call: async (serverId, name, args, signal) => {
				const out = (await this.mcp.callTool({ serverId, name, arguments: (args ?? {}) as Record<string, unknown> }, { signal })) as {
					content?: { type: string; text?: string }[];
					isError?: boolean;
				};
				const text = (out.content ?? []).map((p) => (p.type === "text" ? (p.text ?? "") : JSON.stringify(p))).join("\n");
				if (out.isError) throw new Error(text || "The MCP tool reported an error.");
				return text;
			},
		};
	}

	/** `tally`, when given, counts every model call of the run for the usage ledger. */
	private async deps(tally?: UsageTally): Promise<TurnDeps> {
		const store = sqlThreadStore(this.db);
		const mcp = await this.mcpTools(this.spec);
		const live: ThreadStore = {
			...store,
			append: (m) => {
				store.append(m);
				const turn = m.threadId === THREAD ? toTurn(m, store.approvalStates(THREAD)) : null;
				if (turn) this.send({ type: "message", turn });
			},
		};
		return {
			ownerId: this.key.userId,
			models: modelsFor(this.env),
			gate: harness,
			store: live,
			memory: this.memory(),
			...(mcp ? { mcp } : {}),
			emit: (event) => {
				if (isEphemeral(event)) return this.send({ type: "delta", event });
				tally?.add(event, this.key.name, now());
				// Plugin observers see every stored event; the DO stays up until they finish.
				this.ctx.waitUntil(harness.notify(event, { agent: this.key.name, env: this.env }));
				const seq = store.recordEvent(event);
				this.send({ type: "event", seq, at: now(), event });
			},
			env: this.env,
			newId,
			now,
		};
	}

	private memory() {
		return sqlMemoryStore(this.db, this.fts, newId, now);
	}

	/**
	 * Runs the person's finish actions for a run that just ended, in the background so the reply is not
	 * held up. Each outcome becomes an `action.finished` event, so it shows in the timeline and audit.
	 */
	private afterRun(deps: TurnDeps, spec: AgentSpec, result: TurnResult | null, trigger: Trigger): void {
		if (!result) return;
		const actions = actionsFor(spec.onFinish, trigger, result.status);
		if (!actions.length) return;
		const answer = this.turnsOf(result.added).at(-1)?.content ?? "";
		const report: FinishReport = {
			event: "run.finished",
			agent: spec.name,
			runId: result.runId,
			trigger,
			status: result.status,
			costUsd: result.usage.costUsd,
			answer: answer.slice(0, 4000),
			at: deps.now(),
			...(result.error ? { error: result.error } : {}),
		};
		const done = runFinishActions(this.env, this.key.userId, actions, report).then((outcomes) => {
			for (const o of outcomes) {
				deps.emit({
					type: "action.finished",
					runId: result.runId,
					action: o.type,
					target: o.target,
					ok: o.ok,
					...(o.status ? { status: o.status } : {}),
					...(o.error ? { error: o.error } : {}),
				});
			}
		});
		this.ctx.waitUntil(done);
	}

	/** Keeps the list page's last message current; the DO stays the owner of the thread. */
	private async project(): Promise<void> {
		const last = this.turnsOf(sqlThreadStore(this.db).history(THREAD, 10)).at(-1);
		if (!last) return;
		const { userId, name } = this.key;
		await agentIndex(this.env.DB).setLast(userId, name, last.content, last.createdAt);
	}

	private async exclusive<T>(work: (deps: TurnDeps, signal: AbortSignal) => Promise<T>): Promise<T> {
		if (this.active) throw new BusyError();
		const controller = new AbortController();
		this.active = controller;
		const models = modelsFor(this.env);
		const tally = new UsageTally((ref) => entryFor(models, ref), entryFor(models, SAVINGS_BASELINE));
		try {
			return await work(await this.deps(tally), controller.signal);
		} finally {
			this.active = null;
			await this.project().catch(() => {});
			// Failed and cancelled runs still spent tokens, so they are counted too.
			await usageLedger(this.env.DB)
				.add(this.key.userId, tally.drain())
				.catch(() => {});
		}
	}

	/** Every run goes through here: one at a time, then the person's finish actions for its trigger. */
	private run<T extends TurnResult | null>(spec: AgentSpec, trigger: Trigger, work: (deps: TurnDeps, signal: AbortSignal) => Promise<T>): Promise<T> {
		return this.exclusive(async (deps, signal) => {
			const result = await work(deps, signal);
			this.afterRun(deps, spec, result, trigger);
			return result;
		});
	}

	private async chat(spec: AgentSpec, content: string, origin?: "email"): Promise<{ asked: ChatTurn | null; result: TurnResult }> {
		const trigger = origin === "email" ? "email" : "chat";
		const user: StoredMessage = { id: newId(), threadId: THREAD, message: { role: "user", content }, createdAt: now(), ...(origin ? { origin } : {}) };
		const result = await this.run(spec, trigger, (deps, signal) => {
			expirePending(deps, THREAD);
			deps.store.append(user);
			return runAgent(deps, spec, THREAD, trigger, { signal });
		});
		return { asked: toTurn(user), result };
	}

	/** Cron lives in the DO's own scheduler; one schedule per agent, replaced whenever the spec changes. */
	private async syncSchedule(spec: AgentSpec): Promise<void> {
		for (const s of this.getSchedules()) {
			if (s.callback === "onScheduledRun") await this.cancelSchedule(s.id);
		}
		// One attempt: a failed run is logged, not replayed, so an agent never does its job twice.
		if (spec.schedule) await this.schedule(spec.schedule, "onScheduledRun", { again: false }, { retry: { maxAttempts: 1 } });
	}

	/** A run that never started, recorded so the log says why the agent was quiet. */
	private async skip(reason: string): Promise<"skipped"> {
		const deps = await this.deps();
		const runId = deps.newId();
		const at = deps.now();
		deps.store.saveRun({ id: runId, threadId: THREAD, trigger: "schedule", model: "", status: "skipped", usage: ZERO_USAGE, startedAt: at, endedAt: at, error: reason });
		deps.emit({ type: "run.end", runId, status: "skipped", usage: ZERO_USAGE, error: reason });
		return "skipped";
	}

	/**
	 * Decision (architecture): scheduled runs execute in this DO, not a Workflow. Approvals already
	 * persist here, so a run that waits just ends and resumes when the person decides.
	 * It never overrides the person: pending approvals skip the run, a busy agent retries once.
	 */
	async onScheduledRun(payload?: { again?: boolean; manual?: boolean }): Promise<RunStatus | "not-scheduled"> {
		const spec = this.spec;
		if (!spec || (!spec.schedule && !payload?.manual)) return "not-scheduled";
		const pending = sqlThreadStore(this.db).pendingApprovals(THREAD);
		if (pending.length) return this.skip(`Waiting for your decision on ${pending.map((p) => p.tool).join(", ")}.`);
		if (this.active) {
			if (payload?.again) return this.skip("Still busy with another run.");
			await this.schedule(300, "onScheduledRun", { ...payload, again: true }, { retry: { maxAttempts: 1 } });
			return "skipped";
		}
		const result = await this.run(spec, "schedule", (deps, signal) => {
			const content = `Scheduled run at ${deps.now()} (UTC). Do your scheduled job now.`;
			deps.store.append({ id: deps.newId(), threadId: THREAD, message: { role: "user", content }, origin: "schedule", createdAt: deps.now() });
			return runAgent(deps, spec, THREAD, "schedule", { signal });
		});
		return result.status;
	}

	/**
	 * Mail the Worker already checked: it came from the owner, to an agent they own. The run is a chat
	 * turn marked as email, and the answer goes back in the same thread. Replying to the owner's own
	 * message is part of the conversation they started, so it is not judged as a new outbound send.
	 */
	async onEmail(email: AgentEmail): Promise<void> {
		const spec = this.spec;
		if (!spec) return email.setReject("This agent is not set up yet.");
		const mail = await PostalMime.parse(await email.getRaw());
		const body = (mail.text ?? htmlToText(mail.html ?? "")).trim().slice(0, 4000);
		const subject = mail.subject?.trim() || "(no subject)";
		let answer: string;
		try {
			const { result } = await this.chat(spec, `Email from you, subject "${subject}". Your answer is emailed back to me automatically, so just answer:\n\n${body}`, "email");
			const last = this.turnsOf(result.added).at(-1);
			const waiting = "\n\nOpen Airlock to approve or reject it.";
			answer = result.status === "waiting" ? `${last?.content ?? "I need your approval first."}${waiting}` : (last?.content ?? "Done.");
		} catch (e) {
			answer = AgentRuntime.failure(e).error;
		}
		await this.replyToEmail(email, { fromName: spec.name, subject: `Re: ${subject}`, body: answer });
	}

	private approve(spec: AgentSpec, approvalId: string, approve: boolean): Promise<TurnResult | null> {
		return this.run(spec, "approval", (deps, signal) => resolveApproval(deps, spec, THREAD, approvalId, approve, signal));
	}

	private static failure(e: unknown): { error: string; status: 409 | 500 } {
		if (e instanceof BusyError || e instanceof NotPendingError) return { error: e.message, status: 409 };
		return { error: "Something went wrong on our side. Try again.", status: 500 };
	}

	onConnect(connection: Connection): void {
		const hello: ServerMessage = { type: "hello", lastSeq: sqlRunLog(this.db).lastSeq(), running: this.active !== null };
		connection.send(JSON.stringify(hello));
	}

	async onMessage(connection: Connection, raw: WSMessage): Promise<void> {
		const reply = (msg: ServerMessage) => connection.send(JSON.stringify(msg));
		let parsed: z.infer<typeof ClientMessage>;
		try {
			parsed = ClientMessage.parse(JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw as ArrayBuffer)));
		} catch {
			return reply({ type: "error", error: "That message was not understood." });
		}
		const spec = this.spec;
		if (!spec) return reply({ type: "error", error: "This agent is not set up yet." });
		if (parsed.type === "resume") {
			for (const e of sqlRunLog(this.db).eventsAfter(parsed.after)) reply({ type: "event", ...e });
			return;
		}
		if (parsed.type === "cancel") {
			this.active?.abort();
			return;
		}
		// The run outlives this handler; results reach every socket through `message` and `event`.
		const work = parsed.type === "chat" ? this.chat(spec, parsed.content) : this.approve(spec, parsed.approvalId, parsed.approve);
		this.ctx.waitUntil(work.catch((e) => reply({ type: "error", error: AgentRuntime.failure(e).error })));
	}

	private async answer(run: () => Promise<{ asked: ChatTurn | null; result: TurnResult | null }>): Promise<Response> {
		let asked: ChatTurn | null;
		let result: TurnResult | null;
		try {
			({ asked, result } = await run());
		} catch (e) {
			const { error, status } = AgentRuntime.failure(e);
			return Response.json({ error }, { status });
		}
		if (result?.status === "failed") {
			return Response.json({ error: "The agent could not answer. Try again in a moment.", asked }, { status: 502 });
		}
		const added = result ? this.turnsOf(result.added) : [];
		return Response.json({ asked, answer: added.at(-1) ?? null, added, status: result?.status ?? "waiting", runId: result?.runId });
	}

	/** Internal API the Worker forwards to after it has checked the session and ownership. */
	private readonly api = this.routes();

	private routes() {
		const app = new Hono();
		const spec = () => this.spec as AgentSpec;
		const body = async <T extends z.ZodType>(req: Request, schema: T) => schema.safeParse(await req.json().catch(() => null));
		const invalid = (error: z.ZodError) => Response.json({ error: z.prettifyError(error) }, { status: 400 });

		app.put("/", async (c) => {
			const parsed = await body(c.req.raw, AgentSpec);
			if (!parsed.success) return invalid(parsed.error);
			const unknown = harness.unknownCapabilities(parsed.data);
			if (unknown.length) return c.json({ error: `Unknown capabilities: ${unknown.join(", ")}` }, 400);
			const issues = harness.settingsIssues(parsed.data);
			if (issues.length) return c.json({ error: issues.join(" ") }, 400);
			this.setState({ spec: parsed.data });
			await this.syncSchedule(parsed.data);
			return c.json(parsed.data);
		});
		// Settings the person changes after creation; the name and capabilities stay as made.
		app.patch("/", async (c) => {
			const current = this.spec;
			if (!current) return c.json({ error: "No spec yet. PUT one first." }, 409);
			const parsed = await body(c.req.raw, SettingsPatch);
			if (!parsed.success) return invalid(parsed.error);
			const next = AgentSpec.safeParse({ ...current, ...parsed.data, approval: { ...current.approval, ...parsed.data.approval } });
			if (!next.success) return invalid(next.error);
			const issues = harness.settingsIssues(next.data);
			if (issues.length) return c.json({ error: issues.join(" ") }, 400);
			this.setState({ spec: next.data });
			await this.syncSchedule(next.data);
			await agentIndex(this.env.DB).update(this.key.userId, next.data);
			return c.json(next.data);
		});
		app.delete("/", (c) => {
			this.active?.abort();
			// destroy() aborts this isolate, so the response goes first.
			this.ctx.waitUntil(this.destroy());
			return c.body(null, 204);
		});
		// Everything below needs a spec.
		app.use("*", async (c, next) => (this.spec ? next() : c.json({ error: "No spec yet. PUT one first." }, 409)));

		app.get("/", (c) => c.json({ spec: spec(), tools: harness.toolsFor(spec()).map((t) => t.name), running: this.active !== null }));
		app.get("/messages", (c) => {
			return c.json({ messages: this.turnsOf(sqlThreadStore(this.db).history(THREAD, 200)) });
		});
		app.get("/runs", (c) => c.json({ runs: sqlRunLog(this.db).runs(), running: this.active !== null }));
		// Run the scheduled job now, or once after `inSeconds` through the same alarm a cron uses.
		app.post("/run", async (c) => {
			const parsed = await body(c.req.raw, RunRequest);
			if (!parsed.success) return invalid(parsed.error);
			if (parsed.data.inSeconds) {
				await this.schedule(parsed.data.inSeconds, "onScheduledRun", { manual: true }, { retry: { maxAttempts: 1 } });
				return c.json({ scheduledIn: parsed.data.inSeconds }, 202);
			}
			return c.json({ status: await this.onScheduledRun({ manual: true }) });
		});
		app.get("/mcp", async (c) => {
			await this.mcp.waitForConnections({ timeout: 5000 }).catch(() => {});
			const state = this.getMcpServers();
			const servers = Object.entries(state.servers).map(([id, s]) => ({ id, name: s.name, url: s.server_url, state: s.state, authUrl: s.auth_url, error: s.error }));
			const tools = state.tools.map((t) => ({
				serverId: t.serverId,
				name: t.name,
				description: t.description,
				effect: effectFromHints(t.annotations),
				inputSchema: t.inputSchema,
			}));
			return c.json({ servers, tools });
		});
		app.post("/mcp", async (c) => {
			const parsed = await body(c.req.raw, McpServerRequest);
			if (!parsed.success) return invalid(parsed.error);
			const { name } = this.key;
			try {
				const added = await this.addMcpServer(parsed.data.name, parsed.data.url, {
					// A readable id, so tool names read `mcp_github_create_issue`, not a random id.
					id: parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 24),
					callbackHost: this.env.BETTER_AUTH_URL,
					callbackPath: `api/agents/${encodeURIComponent(name)}/mcp/callback`,
					...(parsed.data.headers ? { transport: { headers: parsed.data.headers } } : {}),
				});
				return c.json(added, added.state === "authenticating" ? 202 : 201);
			} catch (e) {
				return c.json({ error: `Could not connect to that MCP server: ${(e as Error).message}` }, 502);
			}
		});
		app.delete("/mcp/:id", async (c) => {
			await this.removeMcpServer(c.req.param("id"));
			return c.body(null, 204);
		});
		app.get("/memory", (c) => c.json({ notes: this.memory().list(200), summary: this.memory().summary(THREAD)?.summary ?? null }));
		app.delete("/memory/:id", (c) => (this.memory().forget(c.req.param("id")) ? c.body(null, 204) : c.json({ error: "No such note." }, 404)));
		// Decision (product): the audit trail is the event log filtered, so it cannot disagree with it.
		// Tool outcomes are kept only for tools that do more than read.
		app.get("/audit", (c) => {
			const effects = new Map(harness.toolsFor(spec()).map((t) => [t.name, t.effect]));
			const trail = sqlRunLog(this.db)
				.audit(Math.min(Number(c.req.query("limit") ?? 200) || 200, 1000))
				// Tools not in the plugin list (MCP) are kept: their effect comes from server hints at run time.
				.filter(({ event }) => event.type !== "tool.end" || (effects.get(event.tool) ?? "unknown") !== "read");
			return c.json({ audit: trail, permission: spec().permission, web: spec().web });
		});
		app.get("/runs/:id/transcript", (c) => c.json({ messages: sqlRunLog(this.db).transcript(c.req.param("id")) }));
		// One run as a tree of agents (the run and its helpers), each with the steps it took.
		app.get("/runs/:id/activity", (c) => {
			const tree = buildActivity(c.req.param("id"), sqlRunLog(this.db).timeline(c.req.param("id")));
			return tree ? c.json(tree) : c.json({ error: "No such run." }, 404);
		});
		app.get("/runs/:id", (c) => {
			const log = sqlRunLog(this.db);
			return c.json({ helpers: log.children(c.req.param("id")), events: log.timeline(c.req.param("id")) });
		});
		app.get("/events", (c) => {
			const log = sqlRunLog(this.db);
			return c.json({ events: log.eventsAfter(Number(c.req.query("after") ?? 0) || 0), lastSeq: log.lastSeq() });
		});
		app.post("/chat", async (c) => {
			const parsed = await body(c.req.raw, ChatRequest);
			return parsed.success ? this.answer(() => this.chat(spec(), parsed.data.content)) : invalid(parsed.error);
		});
		app.post("/cancel", (c) => {
			if (!this.active) return c.json({ error: "Nothing is running." }, 409);
			this.active.abort();
			return c.body(null, 202);
		});
		app.post("/approvals/:id", async (c) => {
			const parsed = await body(c.req.raw, ApprovalRequest);
			if (!parsed.success) return invalid(parsed.error);
			const id = c.req.param("id");
			return this.answer(async () => ({ asked: null, result: await this.approve(spec(), id, parsed.data.approve) }));
		});
		app.notFound((c) => c.json({ error: "Not found." }, 404));
		return app;
	}

	async onRequest(request: Request): Promise<Response> {
		// The OAuth provider sends the person's browser back here after they sign in to an MCP server.
		if (this.mcp.isCallbackRequest(request)) {
			const result = await this.mcp.handleCallbackRequest(request);
			const { name } = this.key;
			const ok = (result as { authSuccess?: boolean }).authSuccess !== false;
			return Response.redirect(`${this.env.BETTER_AUTH_URL}/app/chats/${encodeURIComponent(name)}?mcp=${ok ? "connected" : "failed"}`, 302);
		}
		return this.api.fetch(request);
	}
}
