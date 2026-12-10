import type { UsageSummary, UsageTotals } from "./types";

const ZERO: UsageTotals = { calls: 0, input: 0, output: 0, costUsd: 0, savedUsd: 0 };

/** One row per day from `since` to today, zeros on quiet days, so charts keep an even time axis. */
export type DayPoint = UsageTotals & { date: Date; tokens: number; [key: string]: unknown };

export function dailySeries(summary: UsageSummary, today = new Date()): DayPoint[] {
	const byDay = new Map(summary.days.map((d) => [d.day, d]));
	const out: DayPoint[] = [];
	const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
	for (let t = Date.parse(`${summary.since}T00:00:00Z`); t <= end; t += 86_400_000) {
		const day = new Date(t).toISOString().slice(0, 10);
		const row = byDay.get(day) ?? ZERO;
		out.push({ ...row, date: new Date(t), tokens: row.input + row.output });
	}
	return out;
}

/** Percent change from the first half of the period to the second; 0 when there is nothing to compare. */
export function halfTrend(values: number[]): number {
	const mid = Math.floor(values.length / 2);
	const sum = (xs: number[]) => xs.reduce((n, x) => n + x, 0);
	const before = sum(values.slice(0, mid));
	const after = sum(values.slice(mid));
	return before > 0 ? ((after - before) / before) * 100 : 0;
}

export const usd = (n: number) => (n === 0 ? "$0" : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);

export const compact = (n: number) => new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(n);

/** A model ref as people read it: `workers-ai:@cf/meta/llama-x` becomes `llama-x`. */
export const modelLabel = (ref: string) => ref.split("/").pop()?.replace(/^local:/, "") ?? ref;
