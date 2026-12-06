import { Agent } from "agents";
import { z } from "zod";
import { harness } from "./plugins";
import { AgentSpec } from "./harness/spec";

const RunBody = z.object({ tool: z.string(), args: z.unknown() });

/** One class runs every agent: the spec is data held in state, the gate is the harness. */
export class AgentRuntime extends Agent<Env, { spec?: AgentSpec }> {
	initialState: { spec?: AgentSpec } = {};

	async onRequest(request: Request): Promise<Response> {
		const spec = this.state.spec;
		if (request.method === "PUT") {
			const parsed = AgentSpec.safeParse(await request.json());
			if (!parsed.success) return Response.json({ error: z.prettifyError(parsed.error) }, { status: 400 });
			const unknown = harness.unknownCapabilities(parsed.data);
			if (unknown.length) return Response.json({ error: `Unknown capabilities: ${unknown.join(", ")}` }, { status: 400 });
			this.setState({ spec: parsed.data });
			return Response.json(parsed.data);
		}
		if (!spec) return Response.json({ error: "No spec yet. PUT one first." }, { status: 409 });
		if (request.method === "GET") {
			return Response.json({ spec, tools: harness.toolsFor(spec).map((t) => t.name) });
		}
		const body = RunBody.safeParse(await request.json());
		if (!body.success) return Response.json({ error: z.prettifyError(body.error) }, { status: 400 });
		try {
			return Response.json(await harness.run(spec, this.env, body.data.tool, body.data.args));
		} catch (e) {
			return Response.json({ error: (e as Error).message }, { status: 403 });
		}
	}
}
