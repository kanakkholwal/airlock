import { describe, expect, it } from "vitest";
import activityEvents from "../../../../packages/catalog/harness/activity-events.json";
import type { RunEvent } from "../../src/contracts/events";
import { buildActivity } from "../../src/harness/activity";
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
	it("activity-expected.json is what buildActivity makes of activity-events.json", async () => {
		const events = activityEvents.events as { seq: number; at: string; event: RunEvent }[];
		const tree = buildActivity(activityEvents.root, events);
		await expect(`${JSON.stringify(tree, null, 2)}\n`).toMatchFileSnapshot("../../../../packages/catalog/harness/activity-expected.json");
	});
	it("plugins.json matches the installed plugins", async () => {
		const file = {
			schema: 1,
			note: "Built-in plugins: id, capabilities, tools (defined in tools.json), hooks, observed events and per-agent settings schema. Written by `pnpm --filter @airlock/cloud contracts`.",
			plugins: harness.manifests(),
		};
		await expect(`${JSON.stringify(file, null, 2)}\n`).toMatchFileSnapshot("../../../../packages/catalog/harness/plugins.json");
	});
});
