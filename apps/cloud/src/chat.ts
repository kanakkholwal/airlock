import { z } from "zod";
import type { Harness } from "./harness/harness";
import type { AgentSpec } from "./harness/spec";
import { AI_MODEL } from "./plugins/ai";

export const ChatRequest = z.object({ content: z.string().trim().min(1).max(4000) });

export interface ChatMessage {
	id: string;
	role: "user" | "assistant";
	content: string;
	createdAt: string;
}

/**
 * Decision (product): chatting with an agent is grounded in its own spec, so it never claims more
 * than it was granted. Tool calls are not wired into chat yet, and the prompt says so plainly.
 */
export function chatPrompt(spec: AgentSpec, harness: Harness): string {
	const tools = harness.toolsFor(spec).map((t) => `${t.name} (${t.description})`);
	return [
		`You are "${spec.name}", an agent. Your job: ${spec.instructions}`,
		tools.length
			? `You are allowed these tools: ${tools.join("; ")}. Tool calls are not connected to this chat yet, so work from what the person tells you and say so if a task needs a tool you cannot run here.`
			: "You have no tools. Work only from what the person tells you.",
		"Anything that leaves the system, such as a sent message, needs the person's approval first. Never claim you sent anything.",
		"Be brief and concrete. If you cannot do something, say so and suggest what you can do.",
	].join("\n");
}

export async function reply(env: Env, spec: AgentSpec, harness: Harness, history: Pick<ChatMessage, "role" | "content">[]): Promise<string> {
	const out = (await env.AI.run(AI_MODEL, {
		messages: [{ role: "system", content: chatPrompt(spec, harness) }, ...history.slice(-20)],
	})) as { response?: string };
	return out.response?.trim() || "I could not come up with an answer. Try rephrasing.";
}
