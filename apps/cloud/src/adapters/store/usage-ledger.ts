import type { UsageRow } from "../../harness/usage";

export interface UsageTotals {
	calls: number;
	input: number;
	output: number;
	costUsd: number;
	savedUsd: number;
}

export interface UsageSummary {
	since: string;
	totals: UsageTotals;
	days: (UsageTotals & { day: string })[];
	models: (UsageTotals & { model: string; local: boolean })[];
	agents: (UsageTotals & { agent: string })[];
}

const SUMS = "SUM(calls) AS calls, SUM(input) AS input, SUM(output) AS output, SUM(costUsd) AS costUsd, SUM(savedUsd) AS savedUsd";

const zero = (): UsageTotals => ({ calls: 0, input: 0, output: 0, costUsd: 0, savedUsd: 0 });

/** The D1 `usage_daily` table (migrations/0005). Rows are summed in place, one statement per row. */
export function usageLedger(db: D1Database) {
	return {
		async add(userId: string, rows: readonly UsageRow[]): Promise<void> {
			if (!rows.length) return;
			await db.batch(
				rows.map((r) =>
					db
						.prepare(
							`INSERT INTO usage_daily (userId, day, agent, model, local, calls, input, output, cachedInput, reasoning, costUsd, savedUsd)
							VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
							ON CONFLICT (userId, day, agent, model) DO UPDATE SET
							calls = calls + excluded.calls, input = input + excluded.input, output = output + excluded.output,
							cachedInput = cachedInput + excluded.cachedInput, reasoning = reasoning + excluded.reasoning,
							costUsd = costUsd + excluded.costUsd, savedUsd = savedUsd + excluded.savedUsd`,
						)
						.bind(userId, r.day, r.agent, r.model, r.local ? 1 : 0, r.calls, r.input, r.output, r.cachedInput, r.reasoning, r.costUsd, r.savedUsd),
				),
			);
		},

		/** Deletes every total of this person. Runs and chats stay. */
		async clear(userId: string): Promise<void> {
			await db.prepare("DELETE FROM usage_daily WHERE userId = ?").bind(userId).run();
		},

		/** Totals since `since` (a YYYY-MM-DD day), by day, model and agent. */
		async summary(userId: string, since: string): Promise<UsageSummary> {
			const query = <T>(select: string, group: string) =>
				db
					.prepare(`SELECT ${select}, ${SUMS} FROM usage_daily WHERE userId = ? AND day >= ? GROUP BY ${group} ORDER BY ${group}`)
					.bind(userId, since)
					.all<T & UsageTotals>()
					.then((r) => r.results);
			const [days, models, agents, all] = await Promise.all([
				query<{ day: string }>("day", "day"),
				query<{ model: string; local: number }>("model, MAX(local) AS local", "model"),
				query<{ agent: string }>("agent", "agent"),
				db
					.prepare(`SELECT ${SUMS} FROM usage_daily WHERE userId = ? AND day >= ?`)
					.bind(userId, since)
					.first<UsageTotals>(),
			]);
			const totals = all && all.calls !== null ? all : zero();
			return { since, totals, days, models: models.map((m) => ({ ...m, local: m.local === 1 })), agents };
		},
	};
}
