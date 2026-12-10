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
	/** The run that wrote it, for its activity page. */
	runId?: string;
	/** Tool calls in this turn that wait for (or got) the person's answer. */
	approvals?: { approvalId: string; tool: string; args: unknown; state: string }[];
}

/** A run as `GET /api/agents/:name/runs` lists it (apps/cloud RunRecord plus its helpers). */
export interface RunSummary {
  id: string;
  trigger: "chat" | "email" | "approval" | "schedule" | "delegate";
  model: string;
  status: "running" | "done" | "waiting" | "failed" | "budget" | "turns" | "cancelled" | "skipped";
  usage: { input: number; output: number; costUsd: number };
  startedAt: string;
  endedAt?: string;
  error?: string;
  helpers: { id: string }[];
}
