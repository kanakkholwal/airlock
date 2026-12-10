import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createHub } from "../src/adapters/models/hub";
import { CATALOG } from "../src/contracts/model";
import localCopy from "../src/generated/chat-models.json";
import copy from "../src/generated/models.json";
import { dropEmpty, expirePending, NotPendingError, resolveApproval, runAgent, type TurnDeps } from "../src/harness/agent";
import { fitHistory } from "../src/harness/context";
import { withFallback } from "../src/harness/fallback";
import { createHarness } from "../src/harness/harness";
import { helperSpec } from "../src/harness/helpers";
import type { Plugin } from "../src/harness/plugin";
import { resolve, RouteError } from "../src/harness/router";
import { AgentSpec } from "../src/harness/spec";
import agents from "../src/plugins/agents";
import { toTurn } from "../src/views";
import localSource from "../../../packages/catalog/chat-models.json";
import source from "../../../packages/catalog/models.json";
import eventsSource from "../../../packages/catalog/harness/events.json";
import { AUDIT_TYPES, isEphemeral } from "../src/contracts/events";
import eventsCopy from "../src/generated/events.json";
import { buildActivity, stepKind } from "../src/harness/activity";
import { call, entry, failing, hub, logged, memoryStore, mockModel, type Script, say } from "./fakes";

const ran: string[] = [];
const tools: Plugin = (api) => {
	api.registerTool({ name: "lookup", effect: "read", capability: "ai", description: "Look up", parameters: z.object({}), run: async () => logged(ran, "lookup", "found it") });
	api.registerTool({ name: "send", capability: "ai", description: "Send", effect: "outbound", parameters: z.object({}), run: async () => logged(ran, "send", "sent") });
	api.registerTool({ name: "big", effect: "read", capability: "ai", description: "Big", parameters: z.object({}), run: async () => "x".repeat(20_000) });
	api.registerTool({
		name: "notify",
		effect: "read", capability: "ai",
		description: "Notify",
		parameters: z.object({ to: z.email().optional() }),
		run: async ({ ownerId }, { to }) => logged(ran, `notify:${to ?? ownerId ?? "owner"}`, "ok"),
	});
};
const gate = createHarness([tools, agents]);
const spec = (o: Record<string, unknown> = {}) => AgentSpec.parse({ name: "a", instructions: "help", capabilities: ["ai"], ...o });

function setup(script: Script[], price = 1) {
	ran.length = 0;
	const model = mockModel(script);
	const store = memoryStore();
	let n = 0;
	const deps: TurnDeps = {
		models: hub({ "p:m": model }, [entry("p:m", { price: { in_per_mtok: price, out_per_mtok: price } })]),
		gate,
		store,
		emit: (e) => void store.recordEvent(e),
		env: {} as Env,
		newId: () => `id${++n}`,
		now: () => "2026-12-09T00:00:00Z",
	};
	store.append({ id: "u", threadId: "t", message: { role: "user", content: "hi" }, createdAt: "" });
	return { deps, store, model };
}

const sent = (model: ReturnType<typeof mockModel>, i: number) => JSON.stringify(model.doStreamCalls[i]?.prompt);
const roles = (store: ReturnType<typeof memoryStore>, thread = "t") => store.messages.filter((m) => m.threadId === thread).map((m) => m.message.role);

describe("catalog", () => {
	it("the cloud copy matches packages/catalog (run `pnpm catalog:sync` if not)", () => {
		expect(copy).toEqual(source);
		expect(localCopy).toEqual(localSource);
	});
	it("tiers follow the eval-backed ratings of the shipped catalog", () => {
		const h = createHub({}, () => mockModel([]));
		expect(resolve(h, { tier: "smart" }).primary.ref).toContain("mistral-small");
		expect(resolve(h, { tier: "cheap" }).primary.ref).toContain("mistral-small");
		expect(resolve(h, { tier: "smart", needs: ["vision"] }).primary.ref).toContain("mistral-small");
		expect(resolve(h, { tier: "smart", needs: ["json"] }).primary.ref).toContain("llama-3.3");
		expect(CATALOG.every((e) => !e.local)).toBe(true);
	});
	it("tiers pick evaluated models; new ones run when named, and paid-plan ones only on a paid account", () => {
		const free = createHub({}, () => mockModel([]));
		expect(resolve(free, { tier: "smart", needs: ["reasoning"] }).primary.ref).toContain("gpt-oss-120b");
		expect(resolve(free, { ref: "workers-ai:@cf/openai/gpt-oss-20b" }).primary.ref).toContain("gpt-oss-20b");
		expect(free.catalog.some((e) => e.paid_plan)).toBe(false);
		expect(createHub({ WORKERS_PAID: "true" }, () => mockModel([])).catalog.some((e) => e.paid_plan)).toBe(true);
	});
});

describe("router", () => {
	const strong = entry("p:strong", { intelligence: 5, speed: 2, price: { in_per_mtok: 5, out_per_mtok: 5 } });
	const quick = entry("p:quick", { intelligence: 3, speed: 5, caps: ["tools"], price: { in_per_mtok: 2, out_per_mtok: 2 } });
	const thrifty = entry("p:thrifty", { intelligence: 3, speed: 3, caps: ["tools"], price: { in_per_mtok: 1, out_per_mtok: 1 } });
	const h = { ...hub({}, [strong, quick, thrifty]), has: (p: string) => p === "p" };
	const order = (r: ReturnType<typeof resolve>) => [r.primary.ref, ...r.fallbacks.map((e) => e.ref)];

	it("ranks the same models differently per tier", () => {
		expect(order(resolve(h, { tier: "smart" }))).toEqual(["p:strong", "p:thrifty", "p:quick"]);
		expect(order(resolve(h, { tier: "fast" }))).toEqual(["p:quick", "p:thrifty", "p:strong"]);
		expect(order(resolve(h, { tier: "cheap" }))).toEqual(["p:thrifty", "p:quick", "p:strong"]);
	});
	it("filters by needs and refuses an unknown ref", () => {
		expect(resolve(h, { tier: "cheap", needs: ["json"] }).primary.ref).toBe("p:strong");
		expect(() => resolve(h, { ref: "q:c" })).toThrow(RouteError);
	});
	it("a local model from the shared catalog brings its ratings and memory, and is free", () => {
		const m = createHub({ LOCAL_LLM_URL: "https://llm.example.com/v1/", LOCAL_LLM_MODEL: "qwen3.5-9b-abliterated-q4" }, () => mockModel([]));
		const local = m.catalog.find((e) => e.ref.startsWith("local:"));
		expect(local).toMatchObject({ intelligence: 4, speed: 2, caps: ["tools", "vision", "reasoning"], max_context: 262144, price: { in_per_mtok: 0, out_per_mtok: 0 } });
		expect(local?.profile).toMatchObject({ heaviness: "medium" });
		expect(local?.local?.memoryBytes).toBeGreaterThan(6 * 1024 ** 3);
		expect(resolve(m, { tier: "cheap", needs: ["tools"] }).primary.ref).toBe("local:qwen3.5-9b-abliterated-q4");
		expect(resolve(m, { tier: "fast" }).primary.ref).not.toContain("local:");
	});
	it("an unknown local model still works with middle ratings", () => {
		const m = createHub({ LOCAL_LLM_URL: "https://x/v1", LOCAL_LLM_MODEL: "my-model" }, () => mockModel([]));
		expect(m.catalog.find((e) => e.ref === "local:my-model")).toMatchObject({ intelligence: 3, speed: 3, context: 8192 });
		expect(createHub({}, () => mockModel([])).has("local")).toBe(false);
	});
});

describe("withFallback", () => {
	it("moves on when a leg fails before output, and tags the answer with the leg that gave it", async () => {
		const seen: string[] = [];
		const m = withFallback(
			[
				{ ref: "p:a", model: mockModel([failing("busy")]) },
				{ ref: "p:b", model: mockModel([say("ok")]) },
			],
			{ onFallback: (from, to) => void seen.push(`${from}->${to}`) },
		);
		const out = await m.doStream({ prompt: [] });
		const parts = [];
		for await (const p of out.stream as unknown as AsyncIterable<{ type: string; modelId?: string }>) parts.push(p);
		expect(seen).toEqual(["p:a->p:b"]);
		expect(parts[0]).toEqual({ type: "response-metadata", modelId: "p:b" });
	});
});

describe("runAgent", () => {
	it("ends when the model stops calling tools, and streams deltas", async () => {
		const { deps, store } = setup([say("hello")]);
		const r = await runAgent(deps, spec(), "t", "chat");
		expect(r.status).toBe("done");
		expect(store.messages.at(-1)?.message).toMatchObject({ role: "assistant" });
		expect(store.events.filter((e) => e.type === "model.delta")).toHaveLength(1);
		expect(store.runs.get(r.runId)?.status).toBe("done");
	});
	it("turns a tool call the model printed as text into a real call", async () => {
		const { deps, store } = setup([say('lookup.call(query="x")'), say("done")]);
		const r = await runAgent(deps, spec(), "t", "chat");
		expect(ran).toEqual(["lookup"]);
		expect(r.status).toBe("done");
		expect(store.events.filter((e) => e.type === "model.delta").map((e) => (e as { text: string }).text)).toEqual(["done"]);
	});
	it("keeps a model's <think> notes as reasoning, not as the answer", async () => {
		const { deps, store } = setup([say("<think>The person greets me.</think>Hello there!")]);
		await runAgent(deps, spec(), "t", "chat");
		const parts = store.messages.at(-1)?.message.content as { type: string; text?: string }[];
		expect(parts.find((p) => p.type === "reasoning")?.text).toContain("greets");
		expect(parts.filter((p) => p.type === "text").map((p) => p.text).join("")).toBe("Hello there!");
	});
	it("runs a call printed after prose, and stores no call text", async () => {
		const { deps, store } = setup([say('Sure, checking. lookup.call(query="x")'), say("done")]);
		await runAgent(deps, spec(), "t", "chat");
		expect(ran).toEqual(["lookup"]);
		expect(JSON.stringify(store.messages)).not.toContain("lookup.call");
	});
	it("runs an allowed tool and shows its result to the model as outside data", async () => {
		const { deps, model } = setup([call(["lookup"]), say("done")]);
		const r = await runAgent(deps, spec(), "t", "chat");
		expect(r.status).toBe("done");
		expect(ran).toEqual(["lookup"]);
		expect(sent(model, 1)).toContain('<tool_output tool=\\"lookup\\">');
	});
	it("stops before an outbound tool and waits for a person", async () => {
		const { deps, store } = setup([call(["send"])]);
		const r = await runAgent(deps, spec(), "t", "chat");
		expect(r.status).toBe("waiting");
		expect(ran).toEqual([]);
		const [pending] = store.pendingApprovals("t");
		expect(pending?.tool).toBe("send");
		const turn = toTurn(store.messages.at(-1) as never, store.approvalStates("t"));
		expect(turn?.approvals?.[0]).toMatchObject({ tool: "send", state: "pending" });
		expect(turn?.content).toContain("approval");
	});
	it("approval runs the tool once and the agent continues", async () => {
		const { deps, store } = setup([call(["send"]), say("Sent for you to check.")]);
		await runAgent(deps, spec(), "t", "chat");
		const id = store.pendingApprovals("t")[0]?.approvalId ?? "";
		const r = await resolveApproval(deps, spec(), "t", id, true);
		expect(ran).toEqual(["send"]);
		expect(r?.status).toBe("done");
		expect(store.approval(id)?.status).toBe("done");
		await expect(resolveApproval(deps, spec(), "t", id, true)).rejects.toBeInstanceOf(NotPendingError);
	});
	it("an approved call interrupted mid-run is never run again", async () => {
		const { deps, store, model } = setup([call(["send"]), say("It did not go through.")]);
		await runAgent(deps, spec(), "t", "chat");
		const record = store.pendingApprovals("t")[0];
		if (!record) throw new Error("expected a pending approval");
		// The state a crash leaves: approval recorded, call marked running, no result in the thread.
		store.saveApproval({ ...record, status: "running" });
		store.append({ id: "r", threadId: "t", message: { role: "tool", content: [{ type: "tool-approval-response", approvalId: record.approvalId, approved: true }] }, createdAt: "" });
		await runAgent(deps, spec(), "t", "approval");
		expect(ran).toEqual([]);
		expect(sent(model, 1)).toContain("is not retried");
	});
	it("rejection never runs the tool and tells the model", async () => {
		const { deps, store, model } = setup([call(["send"]), say("Understood.")]);
		await runAgent(deps, spec(), "t", "chat");
		await resolveApproval(deps, spec(), "t", store.pendingApprovals("t")[0]?.approvalId ?? "", false);
		expect(ran).toEqual([]);
		expect(sent(model, 1)).toContain("rejected");
		const offered = JSON.stringify(model.doStreamCalls[1]?.tools ?? []);
		expect(offered).not.toContain('"send"');
		expect(offered).toContain('"lookup"');
	});
	it("a new message denies waiting calls, keeping history valid", async () => {
		const { deps, store } = setup([call(["send"])]);
		await runAgent(deps, spec(), "t", "chat");
		expirePending(deps, "t");
		expect(store.pendingApprovals("t")).toHaveLength(0);
		expect(roles(store).at(-1)).toBe("tool");
	});
	it("after a new message cancels a waiting call, the next run still works", async () => {
		const { deps, store } = setup([call(["send"]), say("Okay, I will not send it.")]);
		await runAgent(deps, spec(), "t", "chat");
		expirePending(deps, "t");
		store.append({ id: "u2", threadId: "t", message: { role: "user", content: "never mind" }, createdAt: "" });
		const r = await runAgent(deps, spec(), "t", "chat");
		expect(r).toMatchObject({ status: "done" });
		expect(ran).toEqual([]);
	});
	it("a thread with a call that never got a result is repaired, not stuck", async () => {
		const { deps, store } = setup([say("Back on track.")]);
		store.append({ id: "a", threadId: "t", message: { role: "assistant", content: [{ type: "tool-call", toolCallId: "c1", toolName: "lookup", input: {} }] }, createdAt: "" });
		store.append({ id: "u2", threadId: "t", message: { role: "user", content: "hello?" }, createdAt: "" });
		expect((await runAgent(deps, spec(), "t", "chat")).status).toBe("done");
	});
	it("a denied tool never runs", async () => {
		const { deps } = setup([call(["lookup"]), say("ok")]);
		await runAgent(deps, spec({ approval: { lookup: "deny" } }), "t", "chat");
		expect(ran).toEqual([]);
	});
	it("caps tool output", async () => {
		const { deps, model } = setup([call(["big"]), say("ok")]);
		await runAgent(deps, spec(), "t", "chat");
		expect(sent(model, 1)).toContain("[cut at 8000 characters]");
	});
	it("stops at max turns with a visible note", async () => {
		const { deps, store } = setup([call(["lookup"]), call(["lookup"])]);
		const r = await runAgent(deps, spec({ maxTurns: 2 }), "t", "chat");
		expect(r.status).toBe("turns");
		expect(store.messages.at(-1)?.message).toEqual({ role: "assistant", content: expect.stringContaining("most steps") });
	});
	it("stops at the budget before the next model call", async () => {
		const { deps, model } = setup([call(["lookup"]), say("never")], 1_000_000);
		const r = await runAgent(deps, spec({ budgetUsd: 0.01 }), "t", "chat");
		expect(r.status).toBe("budget");
		expect(model.doStreamCalls).toHaveLength(1);
	});
	it("a cancelled run stops", async () => {
		const { deps, model } = setup([call(["lookup"]), say("never")]);
		const controller = new AbortController();
		const emit = deps.emit;
		deps.emit = (e) => {
			emit(e);
			if (e.type === "tool.end") controller.abort();
		};
		const r = await runAgent(deps, spec(), "t", "chat", { signal: controller.signal });
		expect(r.status).toBe("cancelled");
		expect(model.doStreamCalls).toHaveLength(1);
	});
	it("fails cleanly when the model errors", async () => {
		const { deps } = setup([failing("boom")]);
		const r = await runAgent(deps, spec(), "t", "chat");
		expect(r.status).toBe("failed");
	});
});

describe("helpers", () => {
	const root = (o: Record<string, unknown> = {}) =>
		AgentSpec.parse({ name: "root", instructions: "lead", capabilities: ["ai", "agents"], ...o });

	it("a helper never gets more than its parent, never delegates, never sends or asks", () => {
		const child = helperSpec(root({ approval: { lookup: "ask" } }), gate, { task: "x", capabilities: ["ai", "agents", "browser"] }, 0.01);
		expect(child.capabilities).toEqual(["ai"]);
		expect(child.approval).toMatchObject({ send: "deny", lookup: "deny", big: "allow" });
		expect(child.tier).toBe("cheap");
		expect(gate.decide(child, "delegate").kind).toBe("missing");
	});
	it("a helper asked for tool names gets their capabilities, and inherits when nothing valid is asked", () => {
		expect(helperSpec(root(), gate, { task: "x", capabilities: ["lookup"] }, 0.01).capabilities).toEqual(["ai"]);
		expect(helperSpec(root(), gate, { task: "x", capabilities: ["teleport"] }, 0.01).capabilities).toEqual(["ai"]);
	});
	it("run in parallel on their own threads, link to the parent, and roll cost into it", async () => {
		const { deps, store } = setup([call(["delegate", { tasks: [{ task: "find A" }, { task: "find B" }] }]), say("result one"), say("result two"), say("Summary.")]);
		const r = await runAgent(deps, root(), "t", "chat");
		expect(r.status).toBe("done");
		const children = [...store.runs.values()].filter((x) => x.parentRunId === r.runId);
		expect(children).toHaveLength(2);
		expect(children.every((c) => c.trigger === "delegate" && c.status === "done")).toBe(true);
		expect(store.events.filter((e) => e.type === "agent.spawn")).toHaveLength(2);
		const childCost = children.reduce((n, c) => n + c.usage.costUsd, 0);
		expect(r.usage.costUsd).toBeCloseTo(childCost + 40 / 1_000_000);
		expect(new Set(store.messages.map((m) => m.threadId.split(":")[0]))).toEqual(new Set(["t", "helper"]));
	});
});

describe("tool input", () => {
	it("treats empty optional fields as absent, and still rejects real mistakes", () => {
		expect(dropEmpty({ to: "", subject: "Hi", cc: null, n: 0 })).toEqual({ subject: "Hi", n: 0 });
		expect(dropEmpty(["a", ""])).toEqual(["a", ""]);
	});
	it("runs a tool when the model sends an empty optional field, and refuses a bad one", async () => {
		const { deps, model } = setup([call(["notify", { to: "" }]), call(["notify", { to: "not-an-email" }]), say("ok")]);
		await runAgent(deps, spec(), "t", "chat");
		expect(ran).toEqual(["notify:owner"]);
		expect(sent(model, 2)).toContain("Invalid");
	});
});

describe("tool call repair", () => {
	it("fixes a near-miss tool name instead of failing the call", async () => {
		const { deps } = setup([call(["Lookup.call"]), say("ok")]);
		await runAgent(deps, spec(), "t", "chat");
		expect(ran).toEqual(["lookup"]);
	});
	it("leaves a tool the agent does not have unrepaired", async () => {
		const { deps, model } = setup([call(["launch_rocket"]), say("ok")]);
		await runAgent(deps, spec(), "t", "chat");
		expect(ran).toEqual([]);
		expect(sent(model, 1)).toContain("launch_rocket");
	});
});

describe("local helpers", () => {
	it("take turns, since a local server answers one request at a time", async () => {
		ran.length = 0;
		let live = 0;
		let peak = 0;
		const slow = mockModel([]);
		slow.doStream = async () => {
			peak = Math.max(peak, ++live);
			await new Promise((r) => setTimeout(r, 5));
			live--;
			return say("done");
		};
		const parent = mockModel([call(["delegate", { tasks: [{ task: "a" }, { task: "b" }, { task: "c" }] }]), say("all done")]);
		const store = memoryStore();
		let n = 0;
		const deps: TurnDeps = {
			models: hub({ "p:cloud": parent, "local:box": slow }, [
				entry("p:cloud", { intelligence: 5 }),
				{ ...entry("local:box", { intelligence: 3, price: { in_per_mtok: 0, out_per_mtok: 0 } }), local: { memoryBytes: 1 } },
			]),
			gate,
			store,
			emit: (e) => void store.recordEvent(e),
			env: {} as Env,
			newId: () => `id${++n}`,
			now: () => "",
		};
		store.append({ id: "u", threadId: "t", message: { role: "user", content: "go" }, createdAt: "" });
		const root = AgentSpec.parse({ name: "root", instructions: "lead", capabilities: ["ai", "agents"] });
		const r = await runAgent(deps, root, "t", "chat");
		expect(r.status).toBe("done");
		expect([...store.runs.values()].filter((x) => x.parentRunId === r.runId)).toHaveLength(3);
		expect(peak).toBe(1);
	});
});

describe("fitHistory", () => {
	const m = (role: "user" | "assistant" | "tool", size: number): ModelMessage =>
		role === "tool"
			? { role, content: [{ type: "tool-result", toolCallId: "c", toolName: "t", output: { type: "text", value: "c".repeat(size) } }] }
			: { role, content: (role === "user" ? "a" : "b").repeat(size) };
	const small = entry("p:m", { context: 400, max_output: 100 });

	it("drops the oldest blocks first and never splits a tool result from its call", () => {
		const out = fitHistory("sys", 0, [m("user", 400), m("assistant", 600), m("tool", 600), m("user", 3)], small);
		expect(out.messages).toHaveLength(1);
		expect(out.trimmed).toBe(2);
	});
	it("keeps the newest block even when it alone is too big, and drops orphan tool messages", () => {
		expect(fitHistory("sys", 0, [m("user", 5000)], small).messages).toHaveLength(1);
		expect(fitHistory("sys", 0, [m("tool", 5), m("user", 3)], small).messages.map((x) => x.role)).toEqual(["user"]);
	});
});

describe("run inspection", () => {
	const root = () => AgentSpec.parse({ name: "root", instructions: "lead", capabilities: ["ai", "agents"] });
	const stored = (store: ReturnType<typeof memoryStore>) => store.events.map((event, i) => ({ seq: i + 1, at: `t${i + 1}`, event }));

	it("tool events say what kind of action it was, what it touched and how it ended", async () => {
		const { deps, store } = setup([call(["notify", { to: "a@b.co" }]), say("done")]);
		await runAgent(deps, spec(), "t", "chat");
		const start = store.events.find((e) => e.type === "tool.start");
		const end = store.events.find((e) => e.type === "tool.end");
		expect(start).toMatchObject({ tool: "notify", effect: "read", target: "a@b.co", args: '{"to":"a@b.co"}' });
		expect(end).toMatchObject({ ok: true, preview: "ok" });
		expect(start).toMatchObject({ step: 0 });
		expect(store.events.find((e) => e.type === "model.end")).toMatchObject({ step: 0 });
	});

	it("shows a run as a tree of agents with their tasks and steps", async () => {
		const { deps, store } = setup([call(["delegate", { tasks: [{ task: "find A" }, { task: "find B" }] }]), say("result one"), say("result two"), say("Summary.")]);
		const r = await runAgent(deps, root(), "t", "chat");
		const tree = buildActivity(r.runId, stored(store));
		expect(tree).toMatchObject({ runId: r.runId, agent: "root", status: "done" });
		expect(tree?.steps.map((s) => s.kind)).toEqual(["delegated"]);
		expect(tree?.helpers.map((h) => [h.task, h.status, h.parentRunId])).toEqual([
			["find A", "done", r.runId],
			["find B", "done", r.runId],
		]);
	});

	it("names steps from the shared activity rules, and shows paused calls", () => {
		expect(stepKind("web", "cloudflare d1")).toBe("searched");
		expect(stepKind("web", "https://blog.cloudflare.com/")).toBe("read");
		expect(stepKind("private", "C:/notes/a.md")).toBe("opened");
		expect(stepKind("write", undefined)).toBe("changed");
		expect(stepKind("outbound", "you")).toBe("sent");
		expect(stepKind("read", undefined)).toBe("used");
		const usage = { input: 100, output: 20, cachedInput: 0, reasoning: 0, costUsd: 0 };
		const tree = buildActivity("r1", [
			{ seq: 1, at: "a", event: { type: "run.start", runId: "r1", threadId: "t", agent: "a", trigger: "chat", model: "m" } },
			{ seq: 2, at: "b", event: { type: "model.end", runId: "r1", model: "m", usage, ms: 900, finish: "tool-calls", step: 0, ttftMs: 250 } },
			{ seq: 3, at: "c", event: { type: "permission.decided", runId: "r1", tool: "send_email", decision: "ask", rule: "level:basic", reason: "needs approval" } },
			{ seq: 4, at: "d", event: { type: "approval.requested", runId: "r1", approvalId: "a1", callId: "c1", tool: "send_email", args: { to: "you" } } },
			{ seq: 5, at: "e", event: { type: "run.end", runId: "r1", status: "waiting", usage } },
			{ seq: 6, at: "f", event: { type: "approval.resolved", runId: "r1", approvalId: "a1", callId: "c1", tool: "send_email", decision: "approved" } },
		]);
		expect(tree?.steps).toEqual([
			{ seq: 4, at: "d", kind: "asked", callId: "c1", approvalId: "a1", tool: "send_email", args: '{"to":"you"}', request: { to: "you" }, resolution: "approved" },
		]);
		expect(tree?.stats).toEqual({ modelCalls: 1, modelMs: 900, toolMs: 0, firstTokenMs: 250, tokens: 120 });
	});

	it("the shared event list matches the code: examples, live and audit flags", () => {
		expect(eventsCopy).toEqual(eventsSource);
		for (const [type, info] of Object.entries(eventsSource.types)) {
			expect(info.example.type).toBe(type);
			const required = Object.keys(info.fields).filter((f) => !f.endsWith("?"));
			expect(Object.keys(info.example)).toEqual(expect.arrayContaining(required));
		}
		expect(isEphemeral({ type: "model.delta", runId: "r", kind: "text", text: "x" })).toBe(true);
		expect(AUDIT_TYPES).toEqual(["tool.end", "action.finished", "permission.decided", "approval.requested", "approval.resolved"]);
	});
});
