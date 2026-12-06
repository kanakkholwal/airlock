import { z } from "zod";
import type { Plugin } from "../harness/plugin";

export const AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

async function generate(env: Env, system: string, user: string): Promise<string> {
	const out = (await env.AI.run(AI_MODEL, {
		messages: [
			{ role: "system", content: system },
			{ role: "user", content: user },
		],
	})) as { response?: string };
	return out.response ?? "";
}

const ai: Plugin = (api) => {
	api.registerTool({
		name: "summarize",
		capability: "ai",
		description: "Summarize text in three short bullet points.",
		parameters: z.object({ text: z.string().min(1) }),
		run: ({ env }, { text }) => generate(env, "Summarize the user's text in three short bullet points.", text),
	});
	api.registerTool({
		name: "draft_message",
		capability: "ai",
		outbound: true,
		description: "Draft a short message. Never sent; a human approves and sends it.",
		parameters: z.object({ context: z.string().min(1) }),
		run: ({ env }, { context }) => generate(env, "Draft a short, polite message. Output only the message.", context),
	});
};
export default ai;
