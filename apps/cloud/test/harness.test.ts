import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CapabilityError, createHarness } from "../src/harness/harness";
import type { Plugin } from "../src/harness/plugin";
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
