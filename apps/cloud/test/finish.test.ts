import { describe, expect, it } from "vitest";
import { runFinishActions } from "../src/adapters/finish";
import { actionsFor, FinishAction, type FinishReport, signature } from "../src/harness/finish";
import { AgentSpec } from "../src/harness/spec";
import { TEMPLATES } from "../src/templates";
import { logged } from "./fakes";

const report: FinishReport = { event: "run.finished", agent: "briefing", runId: "r1", trigger: "schedule", status: "done", costUsd: 0.001, answer: "Today: A, B.", at: "2026-12-10T07:00:00Z" };

describe("finish actions", () => {
	it("default to scheduled runs that finished or failed", () => {
		const a = FinishAction.parse({ type: "email" });
		expect(actionsFor([a], "schedule", "done")).toHaveLength(1);
		expect(actionsFor([a], "schedule", "failed")).toHaveLength(1);
		expect(actionsFor([a], "chat", "done")).toHaveLength(0);
		expect(actionsFor([a], "schedule", "waiting")).toHaveLength(0);
	});
	it("only accept https webhooks", () => {
		expect(FinishAction.safeParse({ type: "webhook", url: "http://hooks.example/x" }).success).toBe(false);
		expect(FinishAction.safeParse({ type: "webhook", url: "https://hooks.example/x" }).success).toBe(true);
	});
	it("the daily briefing preset emails its result", () => {
		expect(AgentSpec.parse(TEMPLATES.briefing).onFinish).toEqual([{ type: "email", subject: "Your morning briefing", on: ["schedule"], when: ["done"] }]);
	});
	it("signs timestamp.body so receivers can verify with any HMAC library", async () => {
		// Computed independently: python hmac.new(b"s" * 16, b"123.{}", sha256).hexdigest()
		const expected = "sha256=cad5705801d9c15342df47b38d315dc1759159ded5055323309e0b1294380317";
		expect(await signature("s".repeat(16), "123", "{}")).toBe(expected);
	});
	it("posts the report to a webhook with its signature", async () => {
		const seen: { url: string; init: RequestInit }[] = [];
		const f = (async (url: RequestInfo | URL, init?: RequestInit) => logged(seen, { url: String(url), init: init ?? {} }, new Response("ok"))) as typeof fetch;
		const action = FinishAction.parse({ type: "webhook", url: "https://hooks.example/airlock", secret: "k".repeat(16) });
		const [out] = await runFinishActions({} as Env, "u1", [action], report, f);
		expect(out).toMatchObject({ type: "webhook", target: "hooks.example", ok: true, status: 200 });
		const headers = new Headers(seen[0]?.init.headers);
		expect(JSON.parse(String(seen[0]?.init.body))).toEqual(report);
		expect(headers.get("x-airlock-signature")).toBe(await signature("k".repeat(16), headers.get("x-airlock-timestamp") ?? "", String(seen[0]?.init.body)));
	});
	it("refuses a private address and reports a failing receiver instead of throwing", async () => {
		const f = (async () => new Response("no", { status: 500 })) as unknown as typeof fetch;
		const outcomes = await runFinishActions(
			{} as Env,
			"u1",
			[FinishAction.parse({ type: "webhook", url: "https://192.168.1.10/hook" }), FinishAction.parse({ type: "webhook", url: "https://down.example/hook" })],
			report,
			f,
		);
		expect(outcomes.map((o) => o.ok)).toEqual([false, false]);
		expect(outcomes[0]?.error).toContain("private");
		expect(outcomes[1]?.status).toBe(500);
	});
	it("emails the owner the answer", async () => {
		const sent: unknown[] = [];
		const env = {
			EMAIL_FROM: "agents@example.com",
			EMAIL: { send: async (m: unknown) => logged(sent, m, { messageId: "m1" }) },
			DB: { prepare: () => ({ bind: () => ({ first: async () => ({ email: "me@example.com", name: "Me" }) }) }) },
		} as unknown as Env;
		const [out] = await runFinishActions(env, "u1", [FinishAction.parse({ type: "email", subject: "Your morning briefing" })], report);
		expect(out).toMatchObject({ type: "email", ok: true });
		expect(sent[0]).toMatchObject({ to: "me@example.com", subject: "Your morning briefing", text: "Today: A, B." });
	});
});
