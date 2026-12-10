import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseProposal, systemPrompt } from "../src/builder";
import { createHarness } from "../src/harness/harness";
import type { Plugin } from "../src/harness/plugin";

const plugin: Plugin = (api) => {
	api.registerTool({ name: "summarize", effect: "read", capability: "ai", description: "Summarize", parameters: z.object({}), run: async () => 1 });
	api.registerTool({ name: "draft_message", capability: "ai", description: "Draft", effect: "outbound", parameters: z.object({}), run: async () => 1 });
	api.registerTool({ name: "read_page", effect: "read", capability: "browser", description: "Read", parameters: z.object({}), run: async () => 1 });
};
const harness = createHarness([plugin]);
const spec = { name: "news", instructions: "Read news", capabilities: ["ai", "browser"] };

describe("builder", () => {
	it("lists capabilities and tools in the prompt", () => {
		const prompt = systemPrompt(harness);
		expect(prompt).toContain('"browser" gives these tools: read_page');
		expect(prompt).toContain("summarize (Summarize)");
	});
	it("a proposal cannot make an outbound tool run unasked", () => {
		const out = parseProposal(JSON.stringify({ reply: "Done", spec: { ...spec, approval: { draft_message: "allow" } } }), harness);
		expect(out.spec && harness.decide(out.spec, "draft_message").kind).toBe("ask");
	});
	it("keeps deny when the model chose it", () => {
		const out = parseProposal(JSON.stringify({ reply: "ok", spec: { ...spec, approval: { draft_message: "deny" } } }), harness);
		expect(out.spec?.approval.draft_message).toBe("deny");
	});
	it("drops a spec that asks for a capability that does not exist", () => {
		const out = parseProposal(JSON.stringify({ reply: "Sure", spec: { ...spec, capabilities: ["ai", "teleport"] } }), harness);
		expect(out.spec).toBeUndefined();
		expect(out.reply).toContain("teleport");
	});
	it("maps tool-style capability names back to the capability", () => {
		const out = parseProposal(JSON.stringify({ reply: "ok", spec: { ...spec, capabilities: ["browser: read_page", "ai: summarize", "ai"] } }), harness);
		expect(out.spec?.capabilities).toEqual(["browser", "ai"]);
	});
	it("still rejects names that are not capabilities", () => {
		const out = parseProposal(JSON.stringify({ reply: "ok", spec: { ...spec, capabilities: ["teleport: now"] } }), harness);
		expect(out.spec).toBeUndefined();
	});
	it("lists exact capability names in the prompt", () => {
		expect(systemPrompt(harness)).toContain('["ai","browser"]');
	});
	it("returns a clarifying question when spec is null", () => {
		expect(parseProposal(JSON.stringify({ reply: "Which sites?", spec: null }), harness)).toEqual({ reply: "Which sites?" });
	});
	it("reads JSON inside prose or a code fence", () => {
		const raw = "Here you go:\n```json\n" + JSON.stringify({ reply: "Hi", spec: null }) + "\n```";
		expect(parseProposal(raw, harness).reply).toBe("Hi");
	});
	it("survives unreadable output", () => {
		const out = parseProposal("not json at all", harness);
		expect(out.spec).toBeUndefined();
		expect(out.reply.length).toBeGreaterThan(0);
	});
	it("drops junk optional fields instead of rejecting the agent", () => {
		const out = parseProposal(JSON.stringify({ reply: "Ok", spec: { ...spec, schedule: ":null", description: null } }), harness);
		expect(out.spec?.schedule).toBeUndefined();
		expect(out.spec?.name).toBe("news");
	});
	it("drops an invalid schedule and says so", () => {
		const out = parseProposal(JSON.stringify({ reply: "Ok", spec: { ...spec, schedule: "every minute" } }), harness);
		expect(out.spec?.schedule).toBeUndefined();
		expect(out.reply).toContain("left the schedule out");
	});
});
