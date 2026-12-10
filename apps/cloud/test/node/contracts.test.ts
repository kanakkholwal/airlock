import { describe, expect, it } from "vitest";
import { AgentSpec } from "../../src/harness/spec";
import { harness } from "../../src/plugins";

/**
 * packages/catalog/harness/tools.json is written from the registered tools, so the desktop harness
 * offers the same names, effects and argument schemas. Regenerate with `pnpm contracts`.
 */
describe("shared tool definitions", () => {
	it("tools.json matches the registered tools", async () => {
		const all = AgentSpec.parse({ name: "contracts", instructions: "x", capabilities: harness.capabilities() });
		const effects = new Map(harness.catalog().flatMap((c) => c.tools.map((t) => [t.name, { capability: c.capability, effect: t.effect }] as const)));
		const tools = harness.toolDefs(all).map((t) => ({ name: t.name, ...effects.get(t.name), description: t.description, parameters: t.parameters }));
		const file = {
			schema: 1,
			note: "Tools both harnesses offer, written from apps/cloud's plugins by `pnpm --filter @airlock/cloud contracts`. Do not edit by hand.",
			tools,
		};
		await expect(`${JSON.stringify(file, null, 2)}\n`).toMatchFileSnapshot("../../../../packages/catalog/harness/tools.json");
	});
});
