import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import shared from "../../../../packages/catalog/harness/store-schema.json";
import { migrate, type Sql, sqlRunLog, sqlThreadStore } from "../../src/adapters/store/thread-store";
import copy from "../../src/generated/store-schema.json";

/** A real SQLite behind the same tagged-template contract as the Agents SDK's `this.sql`. */
function sqlite(): { db: DatabaseSync; sql: Sql } {
	const db = new DatabaseSync(":memory:");
	const sql = ((strings: TemplateStringsArray, ...values: (string | number | null)[]) =>
		db.prepare(strings.reduce((q, s, i) => q + (i ? "?" : "") + s, "")).all(...values)) as Sql;
	return { db, sql };
}

describe("thread store on SQLite", () => {
	it("the generated schema copy is current", () => expect(copy).toEqual(shared));
	it("creates the shared schema, twice without harm, and round-trips a thread", () => {
		const { db, sql } = sqlite();
		migrate(sql);
		migrate(sql);
		const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
		expect(tables.map((t) => String(t.name))).toEqual(["approvals", "messages", "run_events", "runs"]);
		const store = sqlThreadStore(sql, () => "2026-12-10T00:00:00Z");
		store.append({ id: "m1", threadId: "t", message: { role: "user", content: "hi" }, createdAt: "2026-12-10T00:00:00Z" });
		const usage = { input: 1, output: 2, cachedInput: 0, reasoning: 0, costUsd: 0.001 };
		store.saveRun({ id: "r1", threadId: "t", trigger: "chat", model: "m", status: "done", usage, startedAt: "a", endedAt: "b" });
		expect(store.recordEvent({ type: "run.end", runId: "r1", status: "done", usage })).toBe(1);
		expect(store.history("t", 10).map((m) => m.id)).toEqual(["m1"]);
		expect(sqlRunLog(sql).runs()[0]).toMatchObject({ id: "r1", status: "done", usage });
		store.recordEvent({ type: "tool.start", runId: "r1", callId: "c", tool: "web_search", effect: "web", target: "q" });
		store.recordEvent({ type: "tool.end", runId: "r1", callId: "c", tool: "web_search", ok: true, ms: 1, bytes: 1 });
		// The audit list comes from events.json through json_each, which Durable Object SQLite also has.
		expect(sqlRunLog(sql).audit().map((e) => e.event.type)).toEqual(["tool.end"]);
		store.saveRun({ id: "r2", threadId: "t", trigger: "chat", model: "m", status: "running", usage, startedAt: "c" });
		expect(sqlRunLog(sql).clear()).toBe(1);
		expect(sqlRunLog(sql).runs().map((r) => r.id)).toEqual(["r2"]);
		expect(store.history("t", 10).map((m) => m.id)).toEqual(["m1"]);
	});
});
