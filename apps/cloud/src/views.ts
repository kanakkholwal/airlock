import type { StoredMessage } from "./contracts/message";
import { textOf } from "./contracts/message";
import type { ApprovalStatus } from "./ports";

export interface ChatTurn {
	id: string;
	role: "user" | "assistant";
	content: string;
	createdAt: string;
	runId?: string;
	/** "schedule": the system started this run; render it as an event, not as the person speaking. */
	origin?: "schedule" | "email";
	approvals?: { approvalId: string; tool: string; args: unknown; state: ApprovalStatus }[];
}

/** The web's view of a message. Tool traffic stays internal; a pending approval still gets words. */
export function toTurn(m: StoredMessage, states: ReadonlyMap<string, ApprovalStatus> = new Map()): ChatTurn | null {
	const { message } = m;
	if (message.role !== "user" && message.role !== "assistant") return null;
	const parts = typeof message.content === "string" ? [] : message.content;
	const calls = new Map(parts.flatMap((p) => (p.type === "tool-call" ? [[p.toolCallId, p] as const] : [])));
	const approvals = parts.flatMap((p) => {
		if (p.type !== "tool-approval-request" || p.isAutomatic) return [];
		const call = calls.get(p.toolCallId);
		return [{ approvalId: p.approvalId, tool: call?.toolName ?? "a tool", args: call?.input, state: states.get(p.approvalId) ?? "pending" }];
	});
	const pending = approvals.filter((a) => a.state === "pending").map((a) => a.tool);
	const content = textOf(message) || (pending.length ? `I need your approval to use ${pending.join(", ")}.` : "");
	if (!content && !approvals.length) return null;
	return {
		id: m.id,
		role: message.role,
		content,
		createdAt: m.createdAt,
		...(m.runId ? { runId: m.runId } : {}),
		...(m.origin ? { origin: m.origin } : {}),
		...(approvals.length ? { approvals } : {}),
	};
}

export function turns(messages: readonly StoredMessage[], states: ReadonlyMap<string, ApprovalStatus>): ChatTurn[] {
	return messages.map((m) => toTurn(m, states)).filter((t): t is ChatTurn => t !== null);
}

