import { type FinishAction, type FinishReport, signature } from "../harness/finish";
import { ownerAddress, sendMail } from "./email";
import { checkUrl } from "./web";

export interface FinishOutcome {
	type: FinishAction["type"];
	target: string;
	ok: boolean;
	status?: number;
	error?: string;
}

/** One attempt, 10 seconds. A receiver that needs every event should reply 2xx fast and queue its work. */
async function webhook(action: Extract<FinishAction, { type: "webhook" }>, report: FinishReport, doFetch: typeof fetch): Promise<FinishOutcome> {
	const target = new URL(action.url).hostname;
	try {
		checkUrl(action.url);
		const body = JSON.stringify(report);
		const timestamp = String(Math.floor(Date.now() / 1000));
		const headers: Record<string, string> = { "content-type": "application/json", "x-airlock-event": report.event, "x-airlock-timestamp": timestamp };
		if (action.secret) headers["x-airlock-signature"] = await signature(action.secret, timestamp, body);
		const res = await doFetch(action.url, { method: "POST", headers, body, signal: AbortSignal.timeout(10_000) });
		return { type: "webhook", target, ok: res.ok, status: res.status };
	} catch (e) {
		return { type: "webhook", target, ok: false, error: (e as Error).message.slice(0, 200) };
	}
}

/** Runs every action that matched the finished run; failures are reported, never thrown. */
export async function runFinishActions(
	env: Env,
	ownerId: string,
	actions: readonly FinishAction[],
	report: FinishReport,
	doFetch: typeof fetch = (input, init) => fetch(input, init),
): Promise<FinishOutcome[]> {
	return Promise.all(
		actions.map(async (action): Promise<FinishOutcome> => {
			if (action.type === "webhook") return webhook(action, report, doFetch);
			try {
				const owner = await ownerAddress(env, ownerId);
				if (!owner) throw new Error("No address on file for the owner.");
				const subject = action.subject ?? `${report.agent}: ${report.status === "done" ? "finished" : report.status}`;
				await sendMail(env, { to: owner.email, subject, text: report.answer || report.error || "The run finished with no answer." });
				return { type: "email", target: "you", ok: true };
			} catch (e) {
				return { type: "email", target: "you", ok: false, error: (e as Error).message.slice(0, 200) };
			}
		}),
	);
}
