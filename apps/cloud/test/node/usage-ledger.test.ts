import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { usageLedger } from "../../src/adapters/store/usage-ledger";
import type { UsageRow } from "../../src/harness/usage";

/** Just enough of D1 over a real SQLite to run the ledger's SQL, with the real migrations applied. */
function d1(): D1Database {
	const db = new DatabaseSync(":memory:");
	for (const m of ["0001_auth.sql", "0005_usage.sql"]) db.exec(readFileSync(new URL(`../../migrations/${m}`, import.meta.url), "utf8"));
	db.exec("INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u1', 'Me', 'me@example.com', 1, 0, 0)");
	const statement = (sql: string, values: unknown[] = []) => ({
		bind: (...v: unknown[]) => statement(sql, v),
		run: async () => db.prepare(sql).run(...(values as never[])),
		all: async () => ({ results: db.prepare(sql).all(...(values as never[])) }),
		first: async () => db.prepare(sql).get(...(values as never[])) ?? null,
	});
	return { prepare: (sql: string) => statement(sql), batch: async (s: { run(): Promise<unknown> }[]) => Promise.all(s.map((x) => x.run())) } as unknown as D1Database;
}

const row = (o: Partial<UsageRow>): UsageRow => ({
	day: "2026-12-10",
	agent: "briefing",
	model: "local:box",
	local: true,
	calls: 1,
	input: 100,
	output: 50,
	cachedInput: 0,
	reasoning: 0,
	costUsd: 0,
	savedUsd: 0.01,
	...o,
});

describe("usage ledger on SQLite", () => {
	it("adds into one row per day, agent and model, and sums by day, model and agent", async () => {
		const ledger = usageLedger(d1());
		await ledger.add("u1", [row({}), row({ model: "p:cloud", local: false, costUsd: 0.002, savedUsd: 0 })]);
		await ledger.add("u1", [row({}), row({ day: "2026-12-09", agent: "inbox" })]);
		const s = await ledger.summary("u1", "2026-12-01");
		expect(s.totals).toMatchObject({ calls: 4, input: 400, output: 200 });
		expect(s.totals.savedUsd).toBeCloseTo(0.03, 6);
		expect(s.days.map((d) => [d.day, d.calls])).toEqual([["2026-12-09", 1], ["2026-12-10", 3]]);
		expect(s.models.map((m) => [m.model, m.local, m.calls])).toEqual([["local:box", true, 3], ["p:cloud", false, 1]]);
		expect(s.agents.map((a) => [a.agent, a.calls])).toEqual([["briefing", 3], ["inbox", 1]]);
		expect((await ledger.summary("u1", "2026-12-10")).totals.calls).toBe(3);
		expect((await ledger.summary("nobody", "2026-12-01")).totals.calls).toBe(0);
		await ledger.clear("u1");
		expect((await ledger.summary("u1", "2026-12-01")).totals.calls).toBe(0);
	});
});
