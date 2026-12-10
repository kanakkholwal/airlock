import type { RunEvent, RunStatus, Trigger } from "./contracts/events";
import type { StoredMessage } from "./contracts/message";
import type { Usage } from "./contracts/model";

export type ApprovalStatus = "pending" | "approved" | "rejected" | "expired" | "running" | "done" | "failed";

/** A tool call the agent may not run until a person decides. Keyed by the AI SDK's approval id. */
export interface ApprovalRecord {
	approvalId: string;
	toolCallId: string;
	runId: string;
	threadId: string;
	tool: string;
	args: unknown;
	status: ApprovalStatus;
	output?: string;
}

export interface RunRecord {
	id: string;
	threadId: string;
	parentRunId?: string;
	trigger: Trigger;
	model: string;
	status: RunStatus | "running";
	/** Includes the helpers it started; a helper's own row holds only its share. */
	usage: Usage;
	startedAt: string;
	endedAt?: string;
	error?: string;
}

export interface MemoryNote {
	id: string;
	text: string;
	createdAt: string;
}

/** The agent's own notes and the running summary of chat that no longer fits the model. */
export interface MemoryStore {
	remember(text: string, source?: string): string;
	recall(query: string, limit: number): MemoryNote[];
	list(limit: number): MemoryNote[];
	forget(id: string): boolean;
	summary(threadId: string): { summary: string; throughId: string } | null;
	saveSummary(threadId: string, summary: string, throughId: string): void;
}

/** One tool from an MCP server connected to the agent. */
export interface McpToolInfo {
	serverId: string;
	name: string;
	description?: string;
	inputSchema: Record<string, unknown>;
	annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; openWorldHint?: boolean };
}

/** The agent's connected MCP servers, as the run loop needs them. */
export interface McpTools {
	tools: McpToolInfo[];
	/** The tool's result as text (text parts joined; anything else as JSON). Throws when the server reports an error. */
	call(serverId: string, name: string, args: unknown, signal?: AbortSignal): Promise<string>;
}

/** Thread state for one agent. Synchronous because the DO's SQLite is. */
export interface ThreadStore {
	append(message: StoredMessage): void;
	/** Newest last, at most `limit`. */
	history(threadId: string, limit: number): StoredMessage[];
	saveRun(run: RunRecord): void;
	/** Returns the event's sequence number, which clients use to resume after a reconnect. */
	recordEvent(event: RunEvent): number;
	approval(approvalId: string): ApprovalRecord | undefined;
	approvalForCall(threadId: string, toolCallId: string): ApprovalRecord | undefined;
	saveApproval(record: ApprovalRecord): void;
	pendingApprovals(threadId: string): ApprovalRecord[];
	approvalStates(threadId: string): Map<string, ApprovalStatus>;
}
