import { describe, expect, it } from "vitest";
import shared from "../../../packages/catalog/harness/usage.json";
import { CATALOG } from "../src/contracts/model";
import copy from "../src/generated/usage.json";
import { SAVINGS_BASELINE, savedUsd, UsageTally } from "../src/harness/usage";
import { entry } from "./fakes";

const usage = (input: number, output: number, costUsd: number) => ({ input, output, cachedInput: 0, reasoning: 0, costUsd });
const baseline = CATALOG.find((e) => e.ref === SAVINGS_BASELINE);

describe("usage", () => {
	it("the generated copy is current and the baseline is a shipped cloud model", () => {
		expect(copy).toEqual(shared);
		expect(baseline?.local).toBeUndefined();
	});
	it("savings follow the shared cases (packages/catalog/harness/usage.json)", () => {
		for (const c of shared.cases) expect(savedUsd(c.local, c.input, c.output, baseline)).toBeCloseTo(c.savedUsd, 6);
	});
	it("tallies each model call by day, agent and model, and drains once", () => {
		const local = { ...entry("local:box", { price: { in_per_mtok: 0, out_per_mtok: 0 } }), local: { memoryBytes: 1 } };
		const cloud = entry("p:cloud");
		const tally = new UsageTally((ref) => [local, cloud].find((e) => e.ref === ref), baseline);
		const end = (model: string, u: ReturnType<typeof usage>) => ({ type: "model.end" as const, runId: "r", model, usage: u, ms: 1, finish: "stop" });
		tally.add(end("local:box", usage(1_000_000, 500_000, 0)), "briefing", "2026-12-10T08:00:00Z");
		tally.add(end("local:box", usage(1_000_000, 500_000, 0)), "briefing", "2026-12-10T09:00:00Z");
		tally.add(end("p:cloud", usage(100, 50, 0.001)), "briefing", "2026-12-10T09:00:00Z");
		tally.add({ type: "tool.start", runId: "r", callId: "c", tool: "x", effect: "read" }, "briefing", "2026-12-10T09:00:00Z");
		const rows = tally.drain();
		expect(rows).toHaveLength(2);
		expect(rows.find((r) => r.local)).toMatchObject({ day: "2026-12-10", calls: 2, input: 2_000_000, costUsd: 0 });
		expect(rows.find((r) => r.local)?.savedUsd).toBeCloseTo(2 * 0.6285, 6);
		expect(rows.find((r) => !r.local)).toMatchObject({ calls: 1, costUsd: 0.001, savedUsd: 0 });
		expect(tally.drain()).toEqual([]);
	});
});
