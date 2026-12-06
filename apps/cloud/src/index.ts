import { getAgentByName } from "agents";
import { Hono } from "hono";
import { z } from "zod";
import { createAuth } from "./auth";
import { BuilderRequest, propose } from "./builder";
import { type ChatMessage, ChatRequest, reply } from "./chat";
import { AgentSpec } from "./harness/spec";
import { harness } from "./plugins";
import { TEMPLATES } from "./templates";

export { AgentRuntime } from "./runtime";

const app = new Hono<{ Bindings: Env; Variables: { userId: string } }>();

app.on(["GET", "POST"], "/api/auth/*", (c) => createAuth(c.env).handler(c.req.raw));

// Everything below needs a signed-in session. Agents are always scoped to that user.
app.use("*", async (c, next) => {
	const session = await createAuth(c.env).api.getSession({ headers: c.req.raw.headers });
	if (!session) return c.json({ error: "Sign in first." }, 401);
	c.set("userId", session.user.id);
	await next();
});

app.get("/api/capabilities", (c) => c.json({ capabilities: harness.capabilities() }));
app.get("/api/templates", (c) => c.json(TEMPLATES));

app.post("/api/builder", async (c) => {
	const body = BuilderRequest.safeParse(await c.req.json().catch(() => null));
	if (!body.success) return c.json({ error: z.prettifyError(body.error) }, 400);
	try {
		return c.json(await propose(c.env, harness, body.data.messages));
	} catch {
		return c.json({ error: "The builder could not answer. Try again in a moment." }, 502);
	}
});

app.get("/api/agents", async (c) => {
	const { results } = await c.env.DB.prepare(
		`SELECT a.spec, a.createdAt,
			(SELECT content FROM messages m WHERE m.userId = a.userId AND m.agent = a.name ORDER BY m.createdAt DESC LIMIT 1) AS lastMessage,
			(SELECT createdAt FROM messages m WHERE m.userId = a.userId AND m.agent = a.name ORDER BY m.createdAt DESC LIMIT 1) AS lastAt
		FROM agents a WHERE a.userId = ? ORDER BY COALESCE(lastAt, a.createdAt) DESC`,
	)
		.bind(c.get("userId"))
		.all<{ spec: string; createdAt: string; lastMessage: string | null; lastAt: string | null }>();
	return c.json({
		agents: results.map((r) => ({
			...(JSON.parse(r.spec) as AgentSpec),
			createdAt: r.createdAt,
			lastMessage: r.lastMessage,
			lastAt: r.lastAt,
		})),
	});
});

app.post("/api/agents", async (c) => {
	const parsed = AgentSpec.safeParse(await c.req.json().catch(() => null));
	if (!parsed.success) return c.json({ error: z.prettifyError(parsed.error) }, 400);
	const unknown = harness.unknownCapabilities(parsed.data);
	if (unknown.length) return c.json({ error: `Unknown capabilities: ${unknown.join(", ")}` }, 400);
	const userId = c.get("userId");
	const taken = await c.env.DB.prepare("SELECT 1 FROM agents WHERE userId = ? AND name = ?")
		.bind(userId, parsed.data.name)
		.first();
	if (taken) return c.json({ error: `You already have an agent named "${parsed.data.name}".` }, 409);
	await c.env.DB.prepare("INSERT INTO agents (id, userId, name, spec, createdAt) VALUES (?, ?, ?, ?, ?)")
		.bind(crypto.randomUUID(), userId, parsed.data.name, JSON.stringify(parsed.data), new Date().toISOString())
		.run();
	try {
		const stub = await getAgentByName(c.env.AgentRuntime as never, `${userId}:${parsed.data.name}`);
		const res = await (stub as unknown as Fetcher).fetch("https://agent/", { method: "PUT", body: JSON.stringify(parsed.data) });
		if (!res.ok) throw new Error(`agent init ${res.status}`);
	} catch {
		// Never leave a listed agent that cannot run.
		await c.env.DB.prepare("DELETE FROM agents WHERE userId = ? AND name = ?").bind(userId, parsed.data.name).run();
		return c.json({ error: "Could not start that agent. Try again." }, 502);
	}
	return c.json(parsed.data, 201);
});

app.delete("/api/agents/:name", async (c) => {
	const userId = c.get("userId");
	await c.env.DB.batch([
		c.env.DB.prepare("DELETE FROM messages WHERE userId = ? AND agent = ?").bind(userId, c.req.param("name")),
		c.env.DB.prepare("DELETE FROM agents WHERE userId = ? AND name = ?").bind(userId, c.req.param("name")),
	]);
	return c.body(null, 204);
});

async function ownedSpec(c: { env: Env; get(k: "userId"): string }, name: string): Promise<AgentSpec | null> {
	const row = await c.env.DB.prepare("SELECT spec FROM agents WHERE userId = ? AND name = ?")
		.bind(c.get("userId"), name)
		.first<{ spec: string }>();
	return row ? (JSON.parse(row.spec) as AgentSpec) : null;
}

app.get("/api/agents/:name/messages", async (c) => {
	const name = c.req.param("name");
	if (!(await ownedSpec(c, name))) return c.json({ error: "No such agent." }, 404);
	const { results } = await c.env.DB.prepare(
		"SELECT id, role, content, createdAt FROM messages WHERE userId = ? AND agent = ? ORDER BY createdAt LIMIT 200",
	)
		.bind(c.get("userId"), name)
		.all<ChatMessage>();
	return c.json({ messages: results });
});

app.post("/api/agents/:name/chat", async (c) => {
	const name = c.req.param("name");
	const spec = await ownedSpec(c, name);
	if (!spec) return c.json({ error: "No such agent." }, 404);
	const body = ChatRequest.safeParse(await c.req.json().catch(() => null));
	if (!body.success) return c.json({ error: z.prettifyError(body.error) }, 400);
	const userId = c.get("userId");
	const save = (role: ChatMessage["role"], content: string): ChatMessage => ({
		id: crypto.randomUUID(),
		role,
		content,
		createdAt: new Date().toISOString(),
	});
	const asked = save("user", body.data.content);
	await c.env.DB.prepare("INSERT INTO messages (id, userId, agent, role, content, createdAt) VALUES (?, ?, ?, ?, ?, ?)")
		.bind(asked.id, userId, name, asked.role, asked.content, asked.createdAt)
		.run();
	const { results } = await c.env.DB.prepare(
		"SELECT role, content FROM messages WHERE userId = ? AND agent = ? ORDER BY createdAt DESC LIMIT 20",
	)
		.bind(userId, name)
		.all<Pick<ChatMessage, "role" | "content">>();
	let answer: ChatMessage;
	try {
		answer = save("assistant", await reply(c.env, spec, harness, results.reverse()));
	} catch {
		return c.json({ error: "The agent could not answer. Try again in a moment.", asked }, 502);
	}
	await c.env.DB.prepare("INSERT INTO messages (id, userId, agent, role, content, createdAt) VALUES (?, ?, ?, ?, ?, ?)")
		.bind(answer.id, userId, name, answer.role, answer.content, answer.createdAt)
		.run();
	return c.json({ asked, answer });
});

app.post("/api/agents/:name/run", async (c) => {
	const userId = c.get("userId");
	const owned = await c.env.DB.prepare("SELECT 1 FROM agents WHERE userId = ? AND name = ?")
		.bind(userId, c.req.param("name"))
		.first();
	if (!owned) return c.json({ error: "No such agent." }, 404);
	const stub = await getAgentByName(c.env.AgentRuntime as never, `${userId}:${c.req.param("name")}`);
	return (stub as unknown as Fetcher).fetch("https://agent/", { method: "POST", body: await c.req.text() });
});

export default app;
