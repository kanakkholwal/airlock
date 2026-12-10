import { Agent, type Connection, type WSMessage } from "agents";
import { Hono } from "hono";
import { z } from "zod";
import { modelsFor } from "./adapters/models";
import { agentIndex, splitAgentKey } from "./adapters/store/agent-index";
import { migrate, type Sql, sqlRunLog, sqlThreadStore } from "./adapters/store/thread-store";
import { isEphemeral, type RunEvent } from "./contracts/events";
import type { StoredMessage } from "./contracts/message";
import { expirePending, NotPendingError, resolveApproval, runAgent, type TurnDeps, type TurnResult } from "./harness/agent";
import { AgentSpec } from "./harness/spec";
import { harness } from "./plugins";
import type { ThreadStore } from "./ports";
import { type ChatTurn, toTurn, turns } from "./views";

const ChatRequest = z.object({ content: z.string().trim().min(1).max(4000) });
const ApprovalRequest = z.object({ approve: z.boolean() });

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
export class AgentRuntime extends Agent<Env, { spec?: AgentSpec }> {
	initialState: { spec?: AgentSpec } = {};
	/** In memory on purpose: after a restart nothing is running, and onStart marks stale runs failed. */
	private active: AbortController | null = null;

	/** Stored specs predate newer fields; parsing fills their defaults instead of handing the loop a partial spec. */
	private get spec(): AgentSpec | undefined {
		const parsed = AgentSpec.safeParse(this.state.spec);
		return parsed.success ? parsed.data : undefined;
	}

	private get db(): Sql {
		return this.sql.bind(this) as Sql;
	}

	onStart(): void {
		migrate(this.db);
		sqlRunLog(this.db).failInterrupted(new Date().toISOString());
	}

	/** Our own protocol only; the SDK's state sync would leak the spec into every socket. */
	shouldSendProtocolMessages(): boolean {
		return false;
	}

	private send(msg: ServerMessage): void {
		this.broadcast(JSON.stringify(msg));
	}

	private deps(): TurnDeps {
		const store = sqlThreadStore(this.db);
		const live: ThreadStore = {
			...store,
			append: (m) => {
				store.append(m);
				const turn = m.threadId === THREAD ? toTurn(m, store.approvalStates(THREAD)) : null;
				if (turn) this.send({ type: "message", turn });
			},
		};
		return {
			ownerId: splitAgentKey(this.name).userId,
			models: modelsFor(this.env),
			gate: harness,
			store: live,
			emit: (event) => {
				if (isEphemeral(event)) return this.send({ type: "delta", event });
				const seq = store.recordEvent(event);
				this.send({ type: "event", seq, at: new Date().toISOString(), event });
			},
			env: this.env,
			newId: () => crypto.randomUUID(),
			now: () => new Date().toISOString(),
		};
	}

	/** Keeps the list page's last message current; the DO stays the owner of the thread. */
	private async project(): Promise<void> {
		const store = sqlThreadStore(this.db);
		const [last] = turns(store.history(THREAD, 10), store.approvalStates(THREAD)).slice(-1);
		if (!last) return;
		const { userId, name } = splitAgentKey(this.name);
		await agentIndex(this.env.DB).setLast(userId, name, last.content, last.createdAt);
	}

	private async exclusive<T>(work: (deps: TurnDeps, signal: AbortSignal) => Promise<T>): Promise<T> {
		if (this.active) throw new BusyError();
		const controller = new AbortController();
		this.active = controller;
		try {
			return await work(this.deps(), controller.signal);
		} finally {
			this.active = null;
			await this.project().catch(() => {});
		}
	}

	private chat(spec: AgentSpec, content: string): Promise<{ asked: ChatTurn | null; result: TurnResult }> {
		return this.exclusive(async (deps, signal) => {
			expirePending(deps, THREAD);
			const user: StoredMessage = { id: deps.newId(), threadId: THREAD, message: { role: "user", content }, createdAt: deps.now() };
			deps.store.append(user);
			return { asked: toTurn(user), result: await runAgent(deps, spec, THREAD, "chat", { signal }) };
		});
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
	private skip(reason: string): void {
		const deps = this.deps();
		const runId = deps.newId();
		const at = deps.now();
		const usage = { input: 0, output: 0, cachedInput: 0, reasoning: 0, costUsd: 0 };
		deps.store.saveRun({ id: runId, threadId: THREAD, trigger: "schedule", model: "", status: "skipped", usage, startedAt: at, endedAt: at, error: reason });
		deps.emit({ type: "run.end", runId, status: "skipped", usage, error: reason });
	}

	/**
	 * Decision (architecture): scheduled runs execute in this DO, not a Workflow. Approvals already
	 * persist here, so a run that waits just ends and resumes when the person decides.
	 * It never overrides the person: pending approvals skip the run, a busy agent retries once.
	 */
	async onScheduledRun(payload?: { again?: boolean }): Promise<void> {
		const spec = this.spec;
		if (!spec?.schedule) return;
		const pending = sqlThreadStore(this.db).pendingApprovals(THREAD);
		if (pending.length) return this.skip(`Waiting for your decision on ${pending.map((p) => p.tool).join(", ")}.`);
		if (this.active) {
			if (payload?.again) return this.skip("Still busy with another run.");
			await this.schedule(300, "onScheduledRun", { again: true }, { retry: { maxAttempts: 1 } });
			return;
		}
		await this.exclusive(async (deps, signal) => {
			const content = `Scheduled run at ${deps.now()} (UTC). Do your scheduled job now.`;
			deps.store.append({ id: deps.newId(), threadId: THREAD, message: { role: "user", content }, origin: "schedule", createdAt: deps.now() });
			return runAgent(deps, spec, THREAD, "schedule", { signal });
		});
	}

	private approve(spec: AgentSpec, approvalId: string, approve: boolean): Promise<TurnResult | null> {
		return this.exclusive((deps, signal) => resolveApproval(deps, spec, THREAD, approvalId, approve, signal));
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
		const added = result ? turns(result.added, sqlThreadStore(this.db).approvalStates(THREAD)) : [];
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
			this.setState({ spec: parsed.data });
			await this.syncSchedule(parsed.data);
			return c.json(parsed.data);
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
			const store = sqlThreadStore(this.db);
			return c.json({ messages: turns(store.history(THREAD, 200), store.approvalStates(THREAD)) });
		});
		app.get("/runs", (c) => c.json({ runs: sqlRunLog(this.db).runs(), running: this.active !== null }));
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

	onRequest(request: Request): Promise<Response> {
		return Promise.resolve(this.api.fetch(request));
	}
}
