import type { ModelMessage } from "ai";
import type { Usage } from "./model";

/**
 * Decision (architecture, user 2026-12-09): the AI SDK owns the loop, so its provider-neutral
 * `ModelMessage` is the stored shape. Our envelope adds only what the SDK does not track.
 */
export interface StoredMessage {
	id: string;
	threadId: string;
	message: ModelMessage;
	runId?: string;
	model?: string;
	usage?: Usage;
	/** Set when the system wrote a user-role message, so the UI does not show it as the person's words. */
	origin?: "schedule" | "email";
	createdAt: string;
}

export function textOf(m: ModelMessage): string {
	if (typeof m.content === "string") return m.content;
	return m.content
		.map((p) => (p.type === "text" ? p.text : ""))
		.join("")
		.trim();
}
