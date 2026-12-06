export interface AgentSummary {
	name: string;
	description?: string;
	instructions: string;
	capabilities: string[];
	approval: Record<string, string>;
	schedule?: string;
	createdAt: string;
	lastMessage: string | null;
	lastAt: string | null;
}

export interface ChatTurn {
	id: string;
	role: "user" | "assistant";
	content: string;
	createdAt: string;
}
