import type { MemoryNote, MemoryStore } from "../../ports";
import type { Sql } from "./thread-store";

/**
 * Decision (architecture): notes live in the agent's own SQLite with FTS5 keyword search, like
 * OpenJarvis's zero-dependency default. No embeddings yet, so nothing extra to set up or pay for.
 */
export function migrateMemory(sql: Sql): boolean {
	sql`CREATE TABLE IF NOT EXISTS memories (id TEXT PRIMARY KEY, text TEXT NOT NULL, source TEXT, createdAt TEXT NOT NULL)`;
	sql`CREATE TABLE IF NOT EXISTS summaries (threadId TEXT PRIMARY KEY, summary TEXT NOT NULL, throughId TEXT NOT NULL, updatedAt TEXT NOT NULL)`;
	try {
		sql`CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(text, content='memories', content_rowid='rowid')`;
		sql`CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
			INSERT INTO memories_fts(rowid, text) VALUES (new.rowid, new.text); END`;
		sql`CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
			INSERT INTO memories_fts(memories_fts, rowid, text) VALUES ('delete', old.rowid, old.text); END`;
		return true;
	} catch {
		return false;
	}
}

/** Words worth matching, quoted so FTS5 never reads them as syntax. */
function ftsQuery(text: string): string {
	const words = [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])].slice(0, 12);
	return words.map((w) => `"${w}"`).join(" OR ");
}

export function sqlMemoryStore(sql: Sql, fts: boolean, newId: () => string, now: () => string): MemoryStore {
	return {
		remember(text, source) {
			const id = newId();
			sql`INSERT INTO memories (id, text, source, createdAt) VALUES (${id}, ${text}, ${source ?? null}, ${now()})`;
			return id;
		},
		recall(query, limit) {
			const q = ftsQuery(query);
			if (!q) return [];
			if (fts) {
				return sql<MemoryNote>`SELECT m.id, m.text, m.createdAt FROM memories_fts f JOIN memories m ON m.rowid = f.rowid
					WHERE memories_fts MATCH ${q} ORDER BY rank LIMIT ${limit}`;
			}
			const first = q.split(" OR ")[0]?.replaceAll('"', "") ?? "";
			return sql<MemoryNote>`SELECT id, text, createdAt FROM memories WHERE lower(text) LIKE ${`%${first}%`} ORDER BY rowid DESC LIMIT ${limit}`;
		},
		list(limit) {
			return sql<MemoryNote>`SELECT id, text, createdAt FROM memories ORDER BY rowid DESC LIMIT ${limit}`;
		},
		forget(id) {
			const [row] = sql<{ n: number }>`SELECT COUNT(*) AS n FROM memories WHERE id = ${id}`;
			sql`DELETE FROM memories WHERE id = ${id}`;
			return (row?.n ?? 0) > 0;
		},
		summary(threadId) {
			const [row] = sql<{ summary: string; throughId: string }>`SELECT summary, throughId FROM summaries WHERE threadId = ${threadId}`;
			return row ?? null;
		},
		saveSummary(threadId, summary, throughId) {
			sql`INSERT INTO summaries (threadId, summary, throughId, updatedAt) VALUES (${threadId}, ${summary}, ${throughId}, ${now()})
				ON CONFLICT (threadId) DO UPDATE SET summary = excluded.summary, throughId = excluded.throughId, updatedAt = excluded.updatedAt`;
		},
	};
}
