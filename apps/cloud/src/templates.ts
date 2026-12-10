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
		description: "A short morning briefing from the pages and topics you give it, at 07:00 UTC.",
		instructions: "Each morning search and read the user's sources and topics, then write one short briefing with links.",
		capabilities: ["ai", "browser"],
		schedule: "0 7 * * *",
		// Preset: the briefing lands in your inbox when the morning run finishes.
		onFinish: [{ type: "email", subject: "Your morning briefing", on: ["schedule"], when: ["done"] }],
	}),
} as const;
