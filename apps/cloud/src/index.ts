import { getAgentByName, routeAgentEmail } from "agents";
import { Hono } from "hono";
import { z } from "zod";
import { modelsFor } from "./adapters/models";
import { agentIndex, agentKey } from "./adapters/store/agent-index";
import { usageLedger } from "./adapters/store/usage-ledger";
import { webFor } from "./adapters/web";
import { createAuth } from "./auth";
import { BuilderRequest, propose } from "./builder";
import { entryFor, resolve } from "./harness/router";
import { AgentSpec } from "./harness/spec";
import { SAVINGS_BASELINE } from "./harness/usage";
import { routeInbound } from "./inbound-email";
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
/** Installed plugins with their tools and settings schema, for the agent settings UI. */
app.get("/api/plugins", (c) => c.json({ plugins: harness.manifests() }));
app.get("/api/templates", (c) => c.json(TEMPLATES));
/** Every model this deploy can reach, with its window, capabilities, ratings and labels, for the model picker. */
app.get("/api/models", (c) => {
	const hub = modelsFor(c.env);
	return c.json({
		models: hub.catalog.map((m) => ({ ...m, available: hub.has(m.ref.slice(0, m.ref.indexOf(":"))) })),
		tiers: { smart: resolve(hub, { tier: "smart" }).primary.ref, fast: resolve(hub, { tier: "fast" }).primary.ref, cheap: resolve(hub, { tier: "cheap" }).primary.ref },
	});
});
/** The web provider store: every search and page provider, whether it is set up, and what it costs. */
app.get("/api/web-providers", (c) => c.json({ providers: webFor(c.env).providers() }));

app.post("/api/builder", async (c) => {
	const body = BuilderRequest.safeParse(await c.req.json().catch(() => null));
	if (!body.success) return c.json({ error: z.prettifyError(body.error) }, 400);
	try {
		return c.json(await propose(modelsFor(c.env), harness, body.data.messages));
	} catch {
		return c.json({ error: "The builder could not answer. Try again in a moment." }, 502);
	}
});

/** Tokens, cost and what local models saved, for the last `days` days (default 30, at most 366). */
app.get("/api/usage", async (c) => {
	const days = Math.min(Math.max(Number(c.req.query("days") ?? 30) || 30, 1), 366);
	const since = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
	const baseline = entryFor(modelsFor(c.env), SAVINGS_BASELINE);
	const summary = await usageLedger(c.env.DB).summary(c.get("userId"), since);
	return c.json({ ...summary, baseline: baseline ? { ref: baseline.ref, name: baseline.name } : null });
});

/** Deletes the person's usage totals; runs and chats stay. */
app.delete("/api/usage", async (c) => {
	await usageLedger(c.env.DB).clear(c.get("userId"));
	return c.body(null, 204);
});

app.get("/api/agents", async (c) => c.json({ agents: await agentIndex(c.env.DB).list(c.get("userId")) }));

type Ctx = { env: Env; get(k: "userId"): string };

const agentStub = (c: Ctx, name: string) => getAgentByName(c.env.AgentRuntime, agentKey(c.get("userId"), name));

app.post("/api/agents", async (c) => {
	const parsed = AgentSpec.safeParse(await c.req.json().catch(() => null));
	if (!parsed.success) return c.json({ error: z.prettifyError(parsed.error) }, 400);
	const problem = harness.specProblem(parsed.data);
	if (problem) return c.json({ error: problem }, 400);
	const index = agentIndex(c.env.DB);
	const userId = c.get("userId");
	if (await index.owns(userId, parsed.data.name)) return c.json({ error: `You already have an agent named "${parsed.data.name}".` }, 409);
	await index.add(userId, parsed.data);
	try {
		const res = await (await agentStub(c, parsed.data.name)).fetch("https://agent/", { method: "PUT", body: JSON.stringify(parsed.data) });
		if (!res.ok) throw new Error(`agent init ${res.status}`);
	} catch {
		// Never leave a listed agent that cannot run.
		await index.remove(userId, parsed.data.name);
		return c.json({ error: "Could not start that agent. Try again." }, 502);
	}
	return c.json(parsed.data, 201);
});

app.get("/api/agents/:name", (c) => forward(c, c.req.param("name"), "/"));

/** Change an agent's permission level, site rules, tool settings, schedule or limits. */
app.patch("/api/agents/:name", (c) => forward(c, c.req.param("name"), "/"));

app.delete("/api/agents/:name", async (c) => {
	const name = c.req.param("name");
	await agentIndex(c.env.DB).remove(c.get("userId"), name);
	// The DO wipes its own storage and aborts, so its response may never arrive.
	await (await agentStub(c, name)).fetch("https://agent/", { method: "DELETE" }).catch(() => null);
	return c.body(null, 204);
});

/** The agent's DO owns its thread and runs; these routes check ownership and forward. */
async function forward(c: Ctx & { req: { text(): Promise<string>; method: string } }, name: string, path: string): Promise<Response> {
	if (!(await agentIndex(c.env.DB).owns(c.get("userId"), name))) return Response.json({ error: "No such agent." }, { status: 404 });
	const body = c.req.method === "GET" || c.req.method === "HEAD" ? undefined : await c.req.text();
	return (await agentStub(c, name)).fetch(`https://agent${path}`, { method: c.req.method, body });
}

app.get("/api/agents/:name/messages", (c) => forward(c, c.req.param("name"), "/messages"));
app.get("/api/agents/:name/runs", (c) => forward(c, c.req.param("name"), "/runs"));
app.delete("/api/agents/:name/runs", (c) => forward(c, c.req.param("name"), "/runs"));
app.post("/api/agents/:name/run", (c) => forward(c, c.req.param("name"), "/run"));
app.get("/api/agents/:name/mcp", (c) => forward(c, c.req.param("name"), "/mcp"));
app.post("/api/agents/:name/mcp", (c) => forward(c, c.req.param("name"), "/mcp"));
app.delete("/api/agents/:name/mcp/:id", (c) => forward(c, c.req.param("name"), `/mcp/${encodeURIComponent(c.req.param("id"))}`));
/** OAuth return from an MCP server: the raw request (with its code and state) goes to the agent unchanged. */
app.get("/api/agents/:name/mcp/callback", async (c) => {
	if (!(await agentIndex(c.env.DB).owns(c.get("userId"), c.req.param("name")))) return c.json({ error: "No such agent." }, 404);
	return (await agentStub(c, c.req.param("name"))).fetch(c.req.raw);
});
app.get("/api/agents/:name/memory", (c) => forward(c, c.req.param("name"), "/memory"));
app.delete("/api/agents/:name/memory/:id", (c) => forward(c, c.req.param("name"), `/memory/${encodeURIComponent(c.req.param("id"))}`));
app.get("/api/agents/:name/audit", (c) => forward(c, c.req.param("name"), `/audit?limit=${Number(c.req.query("limit") ?? 200) || 200}`));
app.get("/api/agents/:name/runs/:runId/transcript", (c) =>
	forward(c, c.req.param("name"), `/runs/${encodeURIComponent(c.req.param("runId"))}/transcript`),
);
app.get("/api/agents/:name/runs/:runId/activity", (c) =>
	forward(c, c.req.param("name"), `/runs/${encodeURIComponent(c.req.param("runId"))}/activity`),
);
app.get("/api/agents/:name/runs/:runId", (c) => forward(c, c.req.param("name"), `/runs/${encodeURIComponent(c.req.param("runId"))}`));
app.get("/api/agents/:name/events", (c) => forward(c, c.req.param("name"), `/events?after=${Number(c.req.query("after") ?? 0) || 0}`));
app.post("/api/agents/:name/chat", (c) => forward(c, c.req.param("name"), "/chat"));
app.post("/api/agents/:name/cancel", (c) => forward(c, c.req.param("name"), "/cancel"));

/** Live stream of the agent's events and messages. The session cookie rides on the upgrade request. */
app.get("/api/agents/:name/ws", async (c) => {
	if (c.req.header("upgrade")?.toLowerCase() !== "websocket") return c.json({ error: "Expected a WebSocket upgrade." }, 426);
	if (!(await agentIndex(c.env.DB).owns(c.get("userId"), c.req.param("name")))) return c.json({ error: "No such agent." }, 404);
	return (await agentStub(c, c.req.param("name"))).fetch(c.req.raw);
});
app.post("/api/agents/:name/approvals/:approvalId", (c) =>
	forward(c, c.req.param("name"), `/approvals/${encodeURIComponent(c.req.param("approvalId"))}`),
);

export default {
	fetch: app.fetch,
	/** Mail to agents+<agent-name>@your-domain, routed here by Email Routing. Strangers are refused at the edge. */
	async email(message, env) {
		const route = await routeInbound(env, message.from, message.to);
		if (!route.ok) return message.setReject(route.reason);
		await routeAgentEmail(message, env, { resolver: async () => ({ agentName: "AgentRuntime", agentId: route.agentId }) });
	},
} satisfies ExportedHandler<Env>;
