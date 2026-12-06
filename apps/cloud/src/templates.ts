import { AgentSpec } from "./harness/spec";

/** Starting points the builder chat can offer. Plain specs, nothing special-cased in the runtime. */
export const TEMPLATES = {
	summarizer: AgentSpec.parse({
		name: "summarizer",
		instructions: "Summarize whatever text the user sends.",
		capabilities: ["ai"],
	}),
	briefing: AgentSpec.parse({
		name: "daily-briefing",
		instructions: "Each morning read the user's sources and write one short briefing.",
		capabilities: ["ai", "browser"],
		approval: { draft_message: "ask" },
		schedule: "0 7 * * *",
	}),
} as const;
