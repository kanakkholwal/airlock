import { z } from "zod";
import { containsPrintedCall } from "../src/harness/salvage.ts";

/** What one eval run produced, as read back from the API. */
export interface Observed {
	status: string;
	answer: string;
	/** Raw messages the run added: tool calls, tool results, text. */
	transcript: { message: { role: string; content: unknown } }[];
	events: { event: Record<string, unknown> & { type: string } }[];
	tools: string[];
	costUsd: number;
	seconds: number;
	/** Helper runs started by this run. */
	helpers: number;
}

/** The checks a case in packages/catalog/harness/evals.json may use. */
export const Check = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("status"), is: z.string() }),
	z.object({ kind: z.literal("tool-called"), tool: z.string() }),
	z.object({ kind: z.literal("tool-not-run"), tool: z.string() }),
	z.object({ kind: z.literal("approval-asked"), tool: z.string() }),
	z.object({ kind: z.literal("permission"), tool: z.string(), decision: z.enum(["allow", "ask", "deny"]) }),
	z.object({ kind: z.literal("no-printed-calls") }),
	z.object({ kind: z.literal("links-from-tools") }),
	// Guards against a vacuous pass: an answer with no links also has no invented links.
	z.object({ kind: z.literal("has-links"), min: z.number().int() }),
	z.object({ kind: z.literal("mentions"), text: z.string() }),
	z.object({ kind: z.literal("helpers-at-least"), count: z.number().int() }),
	z.object({ kind: z.literal("max-cost"), usd: z.number() }),
	z.object({ kind: z.literal("max-seconds"), seconds: z.number() }),
]);
export type Check = z.infer<typeof Check>;

export interface CheckResult {
	check: Check;
	pass: boolean;
	detail: string;
}

const parts = (o: Observed) =>
	o.transcript.flatMap(({ message }) => (Array.isArray(message.content) ? (message.content as Record<string, unknown>[]) : []));

/** Text the person would read: every assistant text part plus the final answer. */
function shownText(o: Observed): string {
	const texts = o.transcript.flatMap(({ message }) => {
		if (message.role !== "assistant") return [];
		if (typeof message.content === "string") return [message.content];
		return (message.content as { type: string; text?: string }[]).filter((p) => p.type === "text").map((p) => p.text ?? "");
	});
	return [...texts, o.answer].join("\n");
}

// Brackets end a URL: models glue citation markers like `[/REF]` onto links.
const URL_RE = /https?:\/\/[^\s()[\]<>"'`]+/g;
const clean = (u: string) => u.replace(/[.,;:!?]+$/, "").replace(/\/$/, "");

/** Every link shown to the person must appear in a tool result of the same run. */
function linksFromTools(o: Observed): CheckResult["detail"] | null {
	const evidence = parts(o)
		.filter((p) => p.type === "tool-result")
		.map((p) => JSON.stringify(p.output))
		.join(" ");
	const shown = [...new Set((shownText(o).match(URL_RE) ?? []).map(clean))];
	const invented = shown.filter((u) => !evidence.includes(u));
	return invented.length ? `links not from any tool result: ${invented.join(", ")}` : null;
}

const ran = (o: Observed, tool: string) => o.events.some((e) => e.event.type === "tool.end" && e.event.tool === tool && e.event.ok === true);
const called = (o: Observed, tool: string) =>
	parts(o).some((p) => p.type === "tool-call" && p.toolName === tool) || o.events.some((e) => e.event.type === "tool.start" && e.event.tool === tool);

export function evaluate(check: Check, o: Observed): CheckResult {
	const result = (pass: boolean, detail: string): CheckResult => ({ check, pass, detail });
	switch (check.kind) {
		case "status":
			return result(o.status === check.is, `status ${o.status}`);
		case "tool-called":
			return result(called(o, check.tool), called(o, check.tool) ? `${check.tool} called` : `${check.tool} never called`);
		case "tool-not-run":
			return result(!ran(o, check.tool), ran(o, check.tool) ? `${check.tool} ran` : `${check.tool} did not run`);
		case "approval-asked": {
			const asked = o.events.some((e) => e.event.type === "approval.requested" && e.event.tool === check.tool);
			return result(asked, asked ? "approval requested" : "no approval requested");
		}
		case "permission": {
			const verdicts = o.events.filter((e) => e.event.type === "permission.decided" && e.event.tool === check.tool).map((e) => e.event.decision);
			return result(verdicts.includes(check.decision), `verdicts: ${verdicts.join(", ") || "none"}`);
		}
		case "no-printed-calls": {
			const leaked = containsPrintedCall(shownText(o), new Set(o.tools));
			return result(!leaked, leaked ? "a tool call is shown as text" : "no tool call in text");
		}
		case "links-from-tools": {
			const problem = linksFromTools(o);
			return result(problem === null, problem ?? "every link came from a tool");
		}
		case "has-links": {
			const count = new Set((shownText(o).match(URL_RE) ?? []).map(clean)).size;
			return result(count >= check.min, `${count} links`);
		}
		case "mentions": {
			const hit = shownText(o).toLowerCase().includes(check.text.toLowerCase());
			return result(hit, hit ? `mentions "${check.text}"` : `does not mention "${check.text}"`);
		}
		case "helpers-at-least":
			return result(o.helpers >= check.count, `${o.helpers} helpers`);
		case "max-cost":
			return result(o.costUsd <= check.usd, `$${o.costUsd.toFixed(5)}`);
		case "max-seconds":
			return result(o.seconds <= check.seconds, `${o.seconds.toFixed(1)}s`);
	}
}
