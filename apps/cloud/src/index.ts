import { routeAgentRequest } from "agents";
import { Hono } from "hono";
import { createAuth } from "./auth";
import { harness } from "./plugins";
import { TEMPLATES } from "./templates";

export { AgentRuntime } from "./runtime";

const app = new Hono<{ Bindings: Env }>();

app.on(["GET", "POST"], "/api/auth/*", (c) => createAuth(c.env).handler(c.req.raw));

// Everything below needs a signed-in session.
app.use("*", async (c, next) => {
	const session = await createAuth(c.env).api.getSession({ headers: c.req.raw.headers });
	if (!session) return c.json({ error: "Sign in first." }, 401);
	await next();
});

app.get("/api/capabilities", (c) => c.json({ capabilities: harness.capabilities() }));
app.get("/api/templates", (c) => c.json(TEMPLATES));

app.all("/agents/*", async (c) => (await routeAgentRequest(c.req.raw, c.env)) ?? c.notFound());

export default app;
