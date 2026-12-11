import { describe, expect, it } from "vitest";
import type { UsageSummary } from "@airlock/ui/components/agents/usage/index.js";
import { homeUsage } from "./home-usage";

const NOW = Date.parse("2026-12-12T15:00:00Z");
const day = (d: string, calls: number, tokens: number, savedUsd: number) => ({ day: d, calls, input: tokens, output: 0, costUsd: 0, savedUsd });
const summary = (days: UsageSummary["days"], models: UsageSummary["models"] = []): UsageSummary => ({
  since: "2026-09-13",
  totals: { calls: 0, input: 0, output: 0, costUsd: 0, savedUsd: 0 },
  days,
  models,
  agents: [],
  baseline: null,
});

describe("homeUsage", () => {
  it("sums the last 30 days and compares savings with the 30 before", () => {
    const u = homeUsage(summary([day("2026-12-12", 2, 100, 1), day("2026-11-20", 1, 50, 1), day("2026-11-01", 1, 10, 1)]), NOW);
    expect(u.saved).toBe(2);
    expect(u.tokens).toBe(150);
    expect(u.calls).toBe(3);
    expect(u.savedTrend).toBe(100);
  });

  it("has no trend when the earlier period saved nothing", () => {
    expect(homeUsage(summary([day("2026-12-12", 1, 1, 1)]), NOW).savedTrend).toBeNull();
  });

  it("counts a streak that ended yesterday, and stops at a quiet day", () => {
    const days = [day("2026-12-11", 1, 1, 0), day("2026-12-10", 1, 1, 0), day("2026-12-08", 1, 1, 0)];
    expect(homeUsage(summary(days), NOW).streak).toBe(2);
    expect(homeUsage(summary([day("2026-12-09", 1, 1, 0)]), NOW).streak).toBe(0);
  });

  it("gives the heatmap all 90 days, ending today, with zeros on quiet days", () => {
    const h = homeUsage(summary([day("2026-12-10", 1, 40, 0)]), NOW).heatmap;
    expect(h).toHaveLength(90);
    expect(h.at(-1)).toEqual({ date: "2026-12-12", value: 0 });
    expect(h.at(-3)).toEqual({ date: "2026-12-10", value: 40 });
  });

  it("works out the local share from the models", () => {
    const models = [
      { model: "local:a", local: true, calls: 1, input: 75, output: 0, costUsd: 0, savedUsd: 0 },
      { model: "cf:b", local: false, calls: 1, input: 25, output: 0, costUsd: 0, savedUsd: 0 },
    ];
    expect(homeUsage(summary([], models), NOW).localShare).toBe(75);
  });
});
