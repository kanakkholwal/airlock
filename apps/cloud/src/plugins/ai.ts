import { z } from "zod";
import type { Plugin } from "../harness/plugin";

const ai: Plugin = (api) => {
	api.registerTool({
		name: "summarize",
		capability: "ai",
		description: "Summarize text in three short bullet points.",
		parameters: z.object({ text: z.string().min(1) }),
		run: (ctx, { text }) => ctx.ask("Summarize the user's text in three short bullet points.", text),
	});
	api.registerTool({
		name: "draft_message",
		capability: "ai",
		outbound: true,
		description: "Draft a message the person will send to someone else (an email or chat). Not for answering the person; just reply. A human approves it first.",
		parameters: z.object({ context: z.string().min(1) }),
		run: (ctx, { context }) => ctx.ask("Draft a short, polite message. Output only the message.", context),
	});
};
export default ai;
