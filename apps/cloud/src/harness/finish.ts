import { z } from "zod";
import type { RunStatus, Trigger } from "../contracts/events";

const On = z.array(z.enum(["schedule", "chat", "email", "approval"])).min(1).default(["schedule"]);
const When = z.array(z.enum(["done", "failed", "budget", "turns", "waiting", "cancelled"])).min(1).default(["done", "failed"]);

/**
 * Decision (product): actions the person sets up to run when an agent's run ends. The model can neither
 * add nor trigger them, so they are not judged by the permission level; each one is still audited.
 */
export const FinishAction = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("webhook"),
		url: z.url().refine((u) => u.startsWith("https://"), "Webhooks must use https."),
		/** When set, the body is signed: `x-airlock-signature: sha256=<hex HMAC of timestamp.body>`. */
		secret: z.string().min(16).max(200).optional(),
		on: On,
		when: When,
	}),
	z.object({ type: z.literal("email"), subject: z.string().max(200).optional(), on: On, when: When }),
]);
export type FinishAction = z.infer<typeof FinishAction>;

/** What a finished run reports, to a webhook as JSON or to the person by email. */
export interface FinishReport {
	event: "run.finished";
	agent: string;
	runId: string;
	trigger: Trigger;
	status: RunStatus;
	costUsd: number;
	answer: string;
	at: string;
	error?: string;
}

export function actionsFor(actions: readonly FinishAction[], trigger: Trigger, status: RunStatus): FinishAction[] {
	return actions.filter((a) => (a.on as string[]).includes(trigger) && (a.when as string[]).includes(status));
}

/** HMAC-SHA256 over `timestamp.body`, so a receiver can reject replays as well as forgeries. */
export async function signature(secret: string, timestamp: string, body: string): Promise<string> {
	const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${body}`));
	return `sha256=${[...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}
