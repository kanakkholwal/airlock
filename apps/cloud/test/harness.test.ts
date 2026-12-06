import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CapabilityError, createHarness } from "../src/harness/harness";
import type { Plugin } from "../src/harness/plugin";
import { AgentSpec } from "../src/harness/spec";

const env = {} as Env;
const fake: Plugin = (api) => {
	for (const [name, capability] of [["summarize", "ai"], ["draft_message", "ai"], ["read_page", "browser"]] as const) {
		api.registerTool({ name, capability, description: name, parameters: z.object({}), run: async () => `ran ${name}` });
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
		await expect(harness.run(summarizer, env, "read_page", {})).rejects.toBeInstanceOf(CapabilityError);
	});
	it("scout can browse", async () => {
		expect(await harness.run(scout, env, "read_page", {})).toEqual({ status: "done", result: "ran read_page" });
	});
	it("ask stops before running", async () => {
		expect((await harness.run(scout, env, "draft_message", {})).status).toBe("needs_approval");
	});
	it("deny refuses", async () => {
		const s = spec({ name: "s", capabilities: ["ai"], approval: { summarize: "deny" } });
		expect(await harness.run(s, env, "summarize", {})).toEqual({ status: "denied", tool: "summarize" });
	});
	it("validates tool arguments", async () => {
		const strict = createHarness([(api) => api.registerTool({ name: "t", capability: "ai", description: "t", parameters: z.object({ n: z.number() }), run: async () => 1 })]);
		await expect(strict.run(spec({ name: "s", capabilities: ["ai"] }), env, "t", { n: "x" })).rejects.toThrow();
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
		await h.run(spec({ name: "s", capabilities: ["ai"] }), env, "summarize", {});
		expect(seen).toEqual(["before summarize", "after summarize"]);
	});
});
