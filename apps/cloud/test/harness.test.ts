import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CapabilityError, createHarness } from "../src/harness/harness";
import { definePlugin, type Plugin } from "../src/harness/plugin";
import { AgentSpec } from "../src/harness/spec";

const ctx = { env: {} as Env, ask: async () => "", spawn: async () => [] };
const fake: Plugin = (api) => {
	for (const [name, capability] of [["summarize", "ai"], ["draft_message", "ai"], ["read_page", "browser"]] as const) {
		api.registerTool({ name, effect: "read", capability, description: name, parameters: z.object({}), run: async () => `ran ${name}` });
	}
};
const harness = createHarness([fake]);
const spec = (o: Partial<AgentSpec> & { name: string }) =>
	AgentSpec.parse({ instructions: "x", capabilities: [], ...o });

describe("harness gate", () => {
	const summarizer = spec({ name: "summarizer", capabilities: ["ai"] });
	const scout = spec({ name: "scout", capabilities: ["ai", "browser"], approval: { draft_message: "ask" } });

	it("shows an agent only its capabilities' tools", () => {
		expect(harness.toolsFor(summarizer).map((t) => t.name)).toEqual(["summarize", "draft_message"]);
	});
	it("summarizer cannot browse", async () => {
		expect(harness.decide(summarizer, "read_page").kind).toBe("missing");
		await expect(harness.execute(summarizer, ctx, "read_page", {})).rejects.toBeInstanceOf(CapabilityError);
	});
	it("scout can browse", async () => {
		expect(harness.decide(scout, "read_page")).toMatchObject({ kind: "allow" });
		expect(await harness.execute(scout, ctx, "read_page", {})).toBe("ran read_page");
	});
	it("ask and deny come from the spec", () => {
		expect(harness.decide(scout, "draft_message")).toMatchObject({ kind: "ask" });
		const s = spec({ name: "s", capabilities: ["ai"], approval: { summarize: "deny" } });
		expect(harness.decide(s, "summarize")).toMatchObject({ kind: "deny" });
	});
	it("an outbound tool asks even when the spec says allow or says nothing", () => {
		const g = createHarness([(api) => api.registerTool({ name: "send", capability: "mail", effect: "outbound", description: "s", parameters: z.object({}), run: async () => 1 })]);
		const s = (approval: Record<string, "allow" | "ask" | "deny"> = {}) => spec({ name: "s", capabilities: ["mail"], approval });
		expect(g.decide(s(), "send")).toMatchObject({ kind: "ask" });
		expect(g.decide(s({ send: "allow" }), "send")).toMatchObject({ kind: "ask" });
		expect(g.decide(s({ send: "deny" }), "send")).toMatchObject({ kind: "deny" });
	});
	it("an unknown tool is missing, not a crash", () => {
		expect(harness.decide(scout, "launch_rocket").kind).toBe("missing");
	});
	it("gives models JSON Schema tool definitions", () => {
		const defs = harness.toolDefs(summarizer);
		expect(defs.map((d) => d.name)).toEqual(["summarize", "draft_message"]);
		expect(defs[0]?.parameters.type).toBe("object");
	});
	it("validates tool arguments", async () => {
		const strict = createHarness([(api) => api.registerTool({ name: "t", effect: "read", capability: "ai", description: "t", parameters: z.object({ n: z.number() }), run: async () => 1 })]);
		await expect(strict.execute(spec({ name: "s", capabilities: ["ai"] }), ctx, "t", { n: "x" })).rejects.toThrow();
	});
	it("flags unknown capabilities in a spec", () => {
		expect(harness.unknownCapabilities(spec({ name: "s", capabilities: ["ai", "teleport"] }))).toEqual(["teleport"]);
	});
	it("rejects a tool registered twice", () => {
		expect(() => createHarness([fake, fake])).toThrow("registered twice");
	});
	it("runs hooks around a tool", async () => {
		const seen: string[] = [];
		const h = createHarness([fake, (api) => { api.on("beforeTool", (e) => void seen.push(`before ${e.tool}`)); api.on("afterTool", (e) => void seen.push(`after ${e.tool}`)); }]);
		await h.execute(spec({ name: "s", capabilities: ["ai"] }), ctx, "summarize", {});
		expect(seen).toEqual(["before summarize", "after summarize"]);
	});
});

describe("plugins", () => {
	const counter = definePlugin({
		id: "counter",
		name: "Counter",
		description: "Counts",
		settings: z.object({ step: z.number().int().min(1).default(1) }),
		setup(api) {
			api.registerTool({ name: "count", capability: "ai", effect: "read", description: "c", parameters: z.object({}), run: async (ctx) => `step ${ctx.settings.step}` });
		},
	});
	const ctx = { env: {} as Env, ask: async () => "", spawn: async () => [] };

	it("hand each tool its plugin's settings for this agent, with defaults", async () => {
		const h = createHarness([counter]);
		expect(await h.execute(spec({ name: "a", capabilities: ["ai"] }), ctx, "count", {})).toBe("step 1");
		expect(await h.execute(spec({ name: "a", capabilities: ["ai"], plugins: { counter: { step: 3 } } }), ctx, "count", {})).toBe("step 3");
	});

	it("reject unknown plugins and settings their schema refuses", () => {
		const h = createHarness([counter, fake]);
		expect(h.settingsIssues(spec({ name: "a", plugins: { counter: { step: 2 } } }))).toEqual([]);
		expect(h.settingsIssues(spec({ name: "a", plugins: { nope: {} } }))).toEqual(['Unknown plugin "nope".']);
		expect(h.settingsIssues(spec({ name: "a", plugins: { counter: { step: 0 } } }))[0]).toContain('Settings for "counter"');
		expect(h.settingsIssues(spec({ name: "a", plugins: { "plugin-2": {} } }))).toEqual(['Plugin "plugin-2" has no settings.']);
		expect(() => createHarness([counter, counter])).toThrow('Plugin "counter" is registered twice');
	});

	it("let plugins observe events by type; a failing observer never breaks the run", async () => {
		const seen: string[] = [];
		const watcher = definePlugin({
			id: "watcher",
			name: "Watcher",
			description: "w",
			setup(api) {
				api.onEvent(["run.end"], (e) => void seen.push(`end ${e.runId}`));
				api.onEvent("*", (e) => void seen.push(e.type));
				api.onEvent(["run.start"], () => {
					throw new Error("boom");
				});
			},
		});
		const h = createHarness([watcher]);
		const usage = { input: 0, output: 0, cachedInput: 0, reasoning: 0, costUsd: 0 };
		await h.notify({ type: "run.start", runId: "r", threadId: "t", agent: "a", trigger: "chat", model: "m" }, { agent: "a", env: {} as Env });
		await h.notify({ type: "run.end", runId: "r", status: "done", usage }, { agent: "a", env: {} as Env });
		expect(seen).toEqual(["run.start", "end r", "run.end"]);
	});

	it("describe themselves for the shared manifest", () => {
		const [m] = createHarness([counter]).manifests();
		expect(m).toMatchObject({ id: "counter", capabilities: ["ai"], tools: ["count"], hooks: [], events: [] });
		expect(m?.settings).toMatchObject({ type: "object", properties: { step: { type: "integer", minimum: 1, default: 1 } } });
	});
});
