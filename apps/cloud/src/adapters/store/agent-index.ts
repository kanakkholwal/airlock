import type { AgentSpec } from "../../harness/spec";

export interface ListedAgent extends AgentSpec {
	createdAt: string;
	lastMessage: string | null;
	lastAt: string | null;
}

/**
 * Decision (architecture): the D1 `agents` table is a read copy for the list page and for ownership
 * checks. Each agent's Durable Object owns the real spec and thread; this is the only file with its SQL.
 */
export function agentIndex(db: D1Database) {
	return {
		async list(userId: string): Promise<ListedAgent[]> {
			const { results } = await db
				.prepare("SELECT spec, createdAt, lastMessage, lastAt FROM agents WHERE userId = ? ORDER BY COALESCE(lastAt, createdAt) DESC")
				.bind(userId)
				.all<{ spec: string; createdAt: string; lastMessage: string | null; lastAt: string | null }>();
			return results.map((r) => ({ ...(JSON.parse(r.spec) as AgentSpec), createdAt: r.createdAt, lastMessage: r.lastMessage, lastAt: r.lastAt }));
		},
		async owns(userId: string, name: string): Promise<boolean> {
			return Boolean(await db.prepare("SELECT 1 FROM agents WHERE userId = ? AND name = ?").bind(userId, name).first());
		},
		async add(userId: string, spec: AgentSpec): Promise<void> {
			await db
				.prepare("INSERT INTO agents (id, userId, name, spec, createdAt) VALUES (?, ?, ?, ?, ?)")
				.bind(crypto.randomUUID(), userId, spec.name, JSON.stringify(spec), new Date().toISOString())
				.run();
		},
		async update(userId: string, spec: AgentSpec): Promise<void> {
			await db.prepare("UPDATE agents SET spec = ? WHERE userId = ? AND name = ?").bind(JSON.stringify(spec), userId, spec.name).run();
		},
		async remove(userId: string, name: string): Promise<void> {
			await db.prepare("DELETE FROM agents WHERE userId = ? AND name = ?").bind(userId, name).run();
		},
		async setLast(userId: string, name: string, message: string, at: string): Promise<void> {
			await db.prepare("UPDATE agents SET lastMessage = ?, lastAt = ? WHERE userId = ? AND name = ?").bind(message.slice(0, 200), at, userId, name).run();
		},
	};
}

/** Durable Object name for one person's agent. User ids hold no colon, so the first one splits it back. */
export const agentKey = (userId: string, name: string) => `${userId}:${name}`;

export function splitAgentKey(key: string): { userId: string; name: string } {
	const i = key.indexOf(":");
	return { userId: key.slice(0, i), name: key.slice(i + 1) };
}
