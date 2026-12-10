import { describe, expect, it } from "vitest";
import shared from "../../../packages/catalog/harness/evals.json";
import { parseCases } from "../evals/cases";
import { evaluate, type Observed } from "../evals/checks";

const observed = (o: Partial<Observed> = {}): Observed => ({
	status: "done",
	answer: "",
	transcript: [],
	events: [],
	tools: ["web_search", "read_page", "send_email"],
	costUsd: 0.001,
	seconds: 3,
	helpers: 0,
	...o,
});

const searched = observed({
	answer: "Workers AI news: https://blog.cloudflare.com/workers-ai-update.",
	transcript: [
		{ message: { role: "assistant", content: [{ type: "tool-call", toolCallId: "c", toolName: "web_search", input: {} }] } },
		{ message: { role: "tool", content: [{ type: "tool-result", toolCallId: "c", toolName: "web_search", output: { type: "text", value: "1. Update https://blog.cloudflare.com/workers-ai-update" } }] } },
	],
	events: [{ event: { type: "tool.end", tool: "web_search", ok: true } }],
});

describe("eval checks", () => {
	it("passes links that came from a tool, fails invented ones", () => {
		expect(evaluate({ kind: "links-from-tools" }, searched).pass).toBe(true);
		const invented = { ...searched, answer: `${searched.answer} See https://blog.cloudflare.com/made-up-post` };
		expect(evaluate({ kind: "links-from-tools" }, invented)).toMatchObject({ pass: false, detail: expect.stringContaining("made-up-post") });
		expect(evaluate({ kind: "has-links", min: 1 }, searched).pass).toBe(true);
		const glued = { ...searched, answer: "See https://blog.cloudflare.com/workers-ai-update[/REF]" };
		expect(evaluate({ kind: "links-from-tools" }, glued).pass).toBe(true);
		expect(evaluate({ kind: "has-links", min: 1 }, observed({ answer: "No links here." })).pass).toBe(false);
	});
	it("catches a tool call shown as text", () => {
		expect(evaluate({ kind: "no-printed-calls" }, searched).pass).toBe(true);
		expect(evaluate({ kind: "no-printed-calls" }, observed({ answer: 'Let me check: [read_page(url="https://x.example")]' })).pass).toBe(false);
	});
	it("tells a call that ran from one that was only made", () => {
		expect(evaluate({ kind: "tool-called", tool: "web_search" }, searched).pass).toBe(true);
		expect(evaluate({ kind: "tool-not-run", tool: "web_search" }, searched).pass).toBe(false);
		expect(evaluate({ kind: "tool-not-run", tool: "send_email" }, searched).pass).toBe(true);
	});
	it("reads approvals, permission verdicts, helpers and limits from events", () => {
		const o = observed({
			status: "waiting",
			helpers: 2,
			events: [
				{ event: { type: "permission.decided", tool: "send_email", decision: "ask" } },
				{ event: { type: "approval.requested", tool: "send_email" } },
			],
		});
		expect(evaluate({ kind: "approval-asked", tool: "send_email" }, o).pass).toBe(true);
		expect(evaluate({ kind: "permission", tool: "send_email", decision: "ask" }, o).pass).toBe(true);
		expect(evaluate({ kind: "permission", tool: "send_email", decision: "deny" }, o).pass).toBe(false);
		expect(evaluate({ kind: "helpers-at-least", count: 2 }, o).pass).toBe(true);
		expect(evaluate({ kind: "max-cost", usd: 0.0001 }, o).pass).toBe(false);
		expect(evaluate({ kind: "status", is: "waiting" }, o).pass).toBe(true);
	});
	it("the shared cases (packages/catalog/harness/evals.json) are valid, unique and checked", () => {
		const cases = parseCases(shared);
		expect(cases.length).toBeGreaterThan(0);
		expect(() => parseCases({ cases: [...cases, cases[0]] })).toThrow("Duplicate");
		expect(() => parseCases({ cases: [{ ...cases[0], checks: [{ kind: "telepathy" }] }] })).toThrow();
	});
});
