import { AgentSpec } from "./harness/spec";

/** Starting points the builder chat can offer. Plain specs, nothing special-cased in the runtime. */
export const TEMPLATES = {
	summarizer: AgentSpec.parse({
		name: "summarizer",
		description: "Paste anything and get the three points that matter.",
		instructions: "Summarize whatever text the user sends.",
		capabilities: ["ai"],
	}),
	briefing: AgentSpec.parse({
		name: "daily-briefing",
		description: "A short morning briefing. It works from what you paste in; reading pages for you is coming next.",
		instructions: "Each morning read the user's sources and write one short briefing.",
		capabilities: ["ai", "browser"],
		approval: { draft_message: "ask" },
		schedule: "0 7 * * *",
	}),
} as const;
