import { describe, expect, it } from "vitest";
import { z } from "zod";
import { chatPrompt } from "../src/harness/context";
import { createHarness } from "../src/harness/harness";
import type { Plugin } from "../src/harness/plugin";
import { AgentSpec } from "../src/harness/spec";

const plugin: Plugin = (api) => {
	api.registerTool({ name: "summarize", effect: "read", capability: "ai", description: "Summarize", parameters: z.object({}), run: async () => 1 });
	api.registerTool({ name: "read_page", effect: "read", capability: "browser", description: "Read", parameters: z.object({}), run: async () => 1 });
};
const harness = createHarness([plugin]);

describe("chat prompt", () => {
	it("lists only the tools the agent was granted", () => {
		const spec = AgentSpec.parse({ name: "s", instructions: "Summarize things", capabilities: ["ai"] });
		const prompt = chatPrompt(spec, harness);
		expect(prompt).toContain("summarize");
		expect(prompt).not.toContain("read_page");
		expect(prompt).toContain("Summarize things");
	});
	it("says plainly when there are no tools", () => {
		const spec = AgentSpec.parse({ name: "s", instructions: "Chat", capabilities: [] });
		expect(chatPrompt(spec, harness)).toContain("You have no tools");
	});
	it("never lets the agent claim it sent something", () => {
		const spec = AgentSpec.parse({ name: "s", instructions: "x", capabilities: ["ai"] });
		expect(chatPrompt(spec, harness)).toContain("Never claim you sent anything");
	});
});
