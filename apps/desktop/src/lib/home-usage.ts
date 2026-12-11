import type { UsageSummary } from "@airlock/ui/components/agents/usage/index.js";

export type HomeUsage = {
  saved: number;
  /** Percent change in savings against the 30 days before; null when there is nothing to compare. */
  savedTrend: number | null;
  tokens: number;
  calls: number;
  /** Share of tokens that ran on this computer, 0 to 100. */
  localShare: number;
  /** Days in a row with any model call, ending today or yesterday. */
  streak: number;
  /** All 90 days with tokens, zeros included: the heatmap only draws the range it is given. */
  heatmap: { date: string; value: number }[];
};

const DAY = 86_400_000;
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

/** The home page's numbers from a 90-day summary: the last 30 days, and the 30 before for trend. */
export function homeUsage(summary: UsageSummary, now = Date.now()): HomeUsage {
  const today = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate());
  const byDay = new Map(summary.days.map((d) => [d.day, d]));
  const sum = (from: number, to: number, pick: (d: UsageSummary["days"][number]) => number) => {
    let n = 0;
    for (let t = from; t <= to; t += DAY) {
      const d = byDay.get(isoDay(t));
      if (d) n += pick(d);
    }
    return n;
  };
  const start = today - 29 * DAY;
  const saved = sum(start, today, (d) => d.savedUsd);
  const before = sum(start - 30 * DAY, start - DAY, (d) => d.savedUsd);
  const tokens = sum(start, today, (d) => d.input + d.output);
  const calls = sum(start, today, (d) => d.calls);

  const localTokens = summary.models.filter((m) => m.local).reduce((n, m) => n + m.input + m.output, 0);
  const allTokens = summary.models.reduce((n, m) => n + m.input + m.output, 0);

  // A streak may end yesterday, so a person who has not used it yet today keeps their run.
  let streak = 0;
  let t = (byDay.get(isoDay(today))?.calls ?? 0) > 0 ? today : today - DAY;
  while ((byDay.get(isoDay(t))?.calls ?? 0) > 0) {
    streak++;
    t -= DAY;
  }

  return {
    saved,
    savedTrend: before > 0 ? ((saved - before) / before) * 100 : null,
    tokens,
    calls,
    localShare: allTokens > 0 ? Math.round((localTokens / allTokens) * 100) : 0,
    streak,
    heatmap: Array.from({ length: 90 }, (_, i) => {
      const date = isoDay(today - (89 - i) * DAY);
      const d = byDay.get(date);
      return { date, value: d ? d.input + d.output : 0 };
    }),
  };
}
