import { z } from "zod";
import type { Harness } from "./harness/harness";
import { AgentSpec } from "./harness/spec";
import { AI_MODEL } from "./plugins/ai";

export const BuilderRequest = z.object({
	messages: z
		.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(4000) }))
		.min(1)
		.max(20),
});
export type BuilderTurn = z.infer<typeof BuilderRequest>["messages"][number];

export interface BuilderResult {
	reply: string;
	spec?: AgentSpec;
}

const OUTPUT_SHAPE = {
	type: "object",
	properties: {
		reply: { type: "string" },
		spec: {
			type: ["object", "null"],
			properties: {
				name: { type: "string" },
				instructions: { type: "string" },
				capabilities: { type: "array", items: { type: "string" } },
				approval: { type: "object", additionalProperties: { type: "string", enum: ["allow", "ask", "deny"] } },
				schedule: { type: "string" },
			},
		},
	},
	required: ["reply"],
} as const;

export function systemPrompt(harness: Harness): string {
	const catalog = harness
		.catalog()
		.map((c) => `- ${c.capability}: ${c.tools.map((t) => `${t.name} (${t.description})`).join("; ")}`)
		.join("\n");
	return [
		"You help a person design a small AI agent by chat. An agent is a name, instructions, a list of capabilities and an optional cron schedule.",
		"Only use these capabilities, exactly as named:",
		catalog,
		"Give the agent the fewest capabilities that do the job. Never invent a capability.",
		"If the request is unclear, ask one short question and set spec to null.",
		"Once you know enough, propose the agent: spec filled in, reply a one or two sentence summary of what it will and will not be able to do.",
		'Answer only as JSON: {"reply": string, "spec": object | null}. Names are lowercase with hyphens.',
	].join("\n");
}

function extractJson(raw: string): unknown {
	const start = raw.indexOf("{");
	const end = raw.lastIndexOf("}");
	if (start < 0 || end <= start) return null;
	try {
		return JSON.parse(raw.slice(start, end + 1));
	} catch {
		return null;
	}
}

/** Decision (architecture): the model proposes, code disposes. Anything invalid is dropped, never repaired silently. */
export function parseProposal(raw: string, harness: Harness): BuilderResult {
	const data = extractJson(raw) as { reply?: unknown; spec?: unknown } | null;
	const reply = typeof data?.reply === "string" && data.reply.trim() ? data.reply.trim() : "";
	if (!data) return { reply: "I could not read that. Could you say it another way?" };
	if (data.spec == null) return { reply: reply || "Tell me a bit more about what this agent should do." };

	const parsed = AgentSpec.safeParse(data.spec);
	if (!parsed.success) return { reply: `${reply} I could not make a valid agent from that yet. Could you add detail?`.trim() };
	const unknown = harness.unknownCapabilities(parsed.data);
	if (unknown.length) {
		return { reply: `${reply} It asked for something I cannot give an agent yet (${unknown.join(", ")}).`.trim() };
	}
	return { reply: reply || "Here is the agent.", spec: harness.enforceApprovals(parsed.data) };
}

export async function propose(env: Env, harness: Harness, turns: BuilderTurn[]): Promise<BuilderResult> {
	const out = (await env.AI.run(AI_MODEL, {
		messages: [{ role: "system", content: systemPrompt(harness) }, ...turns],
		response_format: { type: "json_schema", json_schema: OUTPUT_SHAPE },
	} as never)) as { response?: unknown };
	const raw = typeof out.response === "string" ? out.response : JSON.stringify(out.response ?? "");
	return parseProposal(raw, harness);
}
