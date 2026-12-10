import type { JSONSchema7 } from "@ai-sdk/provider";
import { z } from "zod";
import type { Harness } from "./harness/harness";
import { cronIssue } from "./harness/schedule";
import { AgentSpec } from "./harness/spec";
import { generateText, jsonSchema, NoObjectGeneratedError, Output } from "ai";
import { type ModelHub, resolve, routeModel } from "./harness/router";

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

const OUTPUT_SHAPE: JSONSchema7 = {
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
};

export function systemPrompt(harness: Harness): string {
	const names = harness.capabilities();
	const catalog = harness
		.catalog()
		.map((c) =>
			c.tools.length
				? `- "${c.capability}" gives these tools: ${c.tools.map((t) => `${t.name} (${t.description})`).join("; ")}`
				: `- "${c.capability}": ${c.description ?? "tools connected later"}`,
		)
		.join("\n");
	return [
		"You help a person design a small AI agent by chat. An agent is a name, instructions, a list of capabilities and an optional cron schedule (five fields, UTC, at most every 15 minutes).",
		`The capabilities list may only contain these exact names: ${JSON.stringify(names)}. Never put a tool name or anything else in it.`,
		catalog,
		"Give the agent the fewest capabilities that do the job. Never invent a capability.",
		"When the request already names a clear job, propose the agent right away. Ask one short question only when something essential is missing, and set spec to null then.",
		"Never ask about approvals or sending: the system always asks the person before anything is sent.",
		"Leave schedule out unless the person asks for the agent to run on its own at set times.",
		"When you propose, fill spec and make reply a one or two sentence summary of what the agent can and cannot do.",
		'Answer only as JSON: {"reply": string, "spec": object | null}. Names are lowercase with hyphens.',
	].join("\n");
}

/** Models sometimes write "browser: read_page". Keep the capability part so a clear intent still works. */
function normalizeCapabilities(spec: unknown, known: readonly string[]): unknown {
	if (!spec || typeof spec !== "object" || !Array.isArray((spec as { capabilities?: unknown }).capabilities)) return spec;
	const seen = new Set<string>();
	for (const raw of (spec as { capabilities: unknown[] }).capabilities) {
		if (typeof raw !== "string") continue;
		const name = raw.split(":")[0]?.trim().toLowerCase() ?? "";
		seen.add(known.includes(name) ? name : raw);
	}
	return { ...spec, capabilities: [...seen] };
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

const OPTIONAL = ["description", "schedule", "model"] as const;

/**
 * Models fill optional fields with junk (`"schedule": ":null"`). Empty ones are dropped; an invalid
 * schedule is dropped with a note, since an agent that never runs on time beats no agent.
 */
function dropBadOptionals(spec: unknown): { spec: unknown; note?: string } {
	if (!spec || typeof spec !== "object") return { spec };
	const out: Record<string, unknown> = { ...(spec as Record<string, unknown>) };
	let note: string | undefined;
	for (const key of OPTIONAL) {
		const v = out[key];
		if (v == null || (typeof v === "string" && (!v.trim() || /^:?\s*(null|none|undefined)$/i.test(v.trim())))) delete out[key];
	}
	if (typeof out.schedule === "string" && cronIssue(out.schedule)) {
		delete out.schedule;
		note = "I left the schedule out because it was not a valid one; tell me when it should run.";
	}
	return { spec: out, ...(note ? { note } : {}) };
}

/** Decision (architecture): the model proposes, code disposes. Anything invalid is dropped, never repaired silently. */
export function parseProposal(raw: string, harness: Harness): BuilderResult {
	const data = extractJson(raw) as { reply?: unknown; spec?: unknown } | null;
	const reply = typeof data?.reply === "string" && data.reply.trim() ? data.reply.trim() : "";
	if (!data) return { reply: "I could not read that. Could you say it another way?" };
	if (data.spec == null) return { reply: reply || "Tell me a bit more about what this agent should do." };

	const cleaned = dropBadOptionals(data.spec);
	const parsed = AgentSpec.safeParse(normalizeCapabilities(cleaned.spec, harness.capabilities()));
	if (!parsed.success) return { reply: `${reply} I could not make a valid agent from that yet. Could you add detail?`.trim() };
	const unknown = harness.unknownCapabilities(parsed.data);
	if (unknown.length) {
		return { reply: `${reply} It asked for something I cannot give an agent yet (${unknown.join(", ")}).`.trim() };
	}
	const said = [reply || "Here is the agent.", cleaned.note].filter(Boolean).join(" ");
	// Plugin settings are the person's to set, never the model's.
	return { reply: said, spec: { ...parsed.data, plugins: {} } };
}

/** Ample for a spec; a model stuck repeating itself (seen: Scout on cron strings) stops cheaply. */
const BUILDER_MAX_TOKENS = 800;

/**
 * Decision (code, smoke test 2026-12-10): only models with the `json` cap are asked; Scout lost it after
 * looping on cron strings. The next model gets one try when the reply holds no readable JSON at all.
 */
export async function propose(models: ModelHub, harness: Harness, turns: BuilderTurn[]): Promise<BuilderResult> {
	const route = resolve(models, { tier: "smart", needs: ["json"] });
	const tries = [route.primary, ...route.fallbacks].slice(0, 2);
	let last = "";
	for (const entry of tries) {
		try {
			const out = await generateText({
				model: routeModel(models, { primary: entry, fallbacks: [] }, { metadata: { agent: "builder" } }),
				system: systemPrompt(harness),
				messages: turns,
				output: Output.object({ schema: jsonSchema<{ reply: string; spec: unknown }>(OUTPUT_SHAPE) }),
				maxOutputTokens: BUILDER_MAX_TOKENS,
				maxRetries: 1,
			});
			last = out.text;
		} catch (e) {
			// The SDK rejects JSON that misses the schema by a little; our parser keeps what is valid.
			if (!NoObjectGeneratedError.isInstance(e)) throw e;
			last = e.text ?? "";
		}
		if (extractJson(last) !== null) break;
	}
	return parseProposal(last, harness);
}
