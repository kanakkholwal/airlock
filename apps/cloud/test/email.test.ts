import { describe, expect, it } from "vitest";
import { createHarness } from "../src/harness/harness";
import { helperSpec } from "../src/harness/helpers";
import { AgentSpec } from "../src/harness/spec";
import email from "../src/plugins/email";
import { logged } from "./fakes";

const gate = createHarness([email]);
const spec = AgentSpec.parse({ name: "mailer", instructions: "x", capabilities: ["email"] });

function env(send: (m: unknown) => Promise<{ messageId: string }>, from = "agents@example.com") {
	const sent: unknown[] = [];
	return {
		sent,
		env: {
			EMAIL_FROM: from,
			EMAIL: { send: async (m: unknown) => logged(sent, m, await send(m)) },
			DB: { prepare: () => ({ bind: () => ({ first: async () => ({ email: "me@example.com", name: "Me" }) }) }) },
		} as unknown as Env,
	};
}
const ctx = (e: Env, ownerId = "u1") => ({ env: e, ownerId, ask: async () => "", spawn: async () => [] });

describe("send_email", () => {
	it("always waits for the person's approval, and helpers can never send", () => {
		expect(gate.decide(spec, "send_email")).toMatchObject({ kind: "ask" });
		const helper = helperSpec({ ...spec, capabilities: ["email"] }, gate, { task: "x" }, 0.01);
		expect(gate.decide(helper, "send_email")).toMatchObject({ kind: "deny" });
	});
	it("sends to the person when no address is given", async () => {
		const { env: e, sent } = env(async () => ({ messageId: "m1" }));
		const out = await gate.execute(spec, ctx(e), "send_email", { subject: "Briefing", text: "Hello" });
		expect(out).toMatchObject({ text: "Sent to you (message m1).", card: { kind: "message", to: "you" } });
		expect(sent[0]).toEqual({ from: "agents@example.com", to: "me@example.com", subject: "Briefing", text: "Hello" });
	});
	it("explains the paid-plan rule when another recipient is refused", async () => {
		const refuse = async () => {
			throw Object.assign(new Error("nope"), { code: "E_RECIPIENT_PLAN_RESTRICTED" });
		};
		const { env: e } = env(refuse);
		await expect(gate.execute(spec, ctx(e), "send_email", { to: "friend@example.org", subject: "Hi", text: "Hi" })).rejects.toThrow("Workers Paid");
	});
	it("says what to set up when email is not configured", async () => {
		const { env: e } = env(async () => ({ messageId: "x" }), "");
		await expect(gate.execute(spec, ctx(e), "send_email", { subject: "Hi", text: "Hi" })).rejects.toThrow("EMAIL_FROM");
	});
	it("rejects a malformed address before anything is sent", async () => {
		const { env: e, sent } = env(async () => ({ messageId: "x" }));
		await expect(gate.execute(spec, ctx(e), "send_email", { to: "not-an-email", subject: "Hi", text: "Hi" })).rejects.toThrow();
		expect(sent).toHaveLength(0);
	});
});
