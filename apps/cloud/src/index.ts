import { getAgentByName } from "agents";
import { Hono } from "hono";
import { z } from "zod";
import { createAuth } from "./auth";
import { BuilderRequest, propose } from "./builder";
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
	const { results } = await c.env.DB.prepare("SELECT spec FROM agents WHERE userId = ? ORDER BY createdAt")
		.bind(c.get("userId"))
		.all<{ spec: string }>();
	return c.json({ agents: results.map((r) => JSON.parse(r.spec) as AgentSpec) });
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
	const stub = await getAgentByName(c.env.AgentRuntime as never, `${userId}:${parsed.data.name}`);
	await (stub as unknown as Fetcher).fetch("https://agent/", { method: "PUT", body: JSON.stringify(parsed.data) });
	return c.json(parsed.data, 201);
});

app.delete("/api/agents/:name", async (c) => {
	await c.env.DB.prepare("DELETE FROM agents WHERE userId = ? AND name = ?").bind(c.get("userId"), c.req.param("name")).run();
	return c.body(null, 204);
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
