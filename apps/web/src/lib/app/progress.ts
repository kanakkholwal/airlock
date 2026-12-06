import type { AgentSummary } from "./types";

export interface Step {
	label: string;
	done: boolean;
	href: string;
}

/** Real progress from what the user has done, not a checklist they tick by hand. */
export function gettingStarted(agents: AgentSummary[]): { steps: Step[]; done: number; next: Step | undefined } {
	const first = agents[0];
	const steps: Step[] = [
		{ label: "Build an agent", done: agents.length > 0, href: "/app/new" },
		{
			label: "Send it a message",
			done: agents.some((a) => a.lastMessage),
			href: first ? `/app/chats/${encodeURIComponent(first.name)}` : "/app/new",
		},
		{ label: "Put one on a schedule", done: agents.some((a) => a.schedule), href: "/app/new" },
	];
	return { steps, done: steps.filter((s) => s.done).length, next: steps.find((s) => !s.done) };
}
