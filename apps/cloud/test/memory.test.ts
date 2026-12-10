import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { runAgent, type TurnDeps } from "../src/harness/agent";
import { createHarness } from "../src/harness/harness";
import { AgentSpec } from "../src/harness/spec";
import memory from "../src/plugins/memory";
import { call, entry, hub, memoryNotes, memoryStore, type Script, say } from "./fakes";

const gate = createHarness([memory]);
const usage = { inputTokens: { total: 5, noCache: 5, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };

function setup(script: Script[], context = 8000) {
	const model = new MockLanguageModelV4({
		doStream: script,
		doGenerate: { content: [{ type: "text", text: "- The person likes short answers." }], finishReason: { unified: "stop", raw: "stop" }, usage, warnings: [] },
	});
	const store = memoryStore();
	const notes = memoryNotes();
	let n = 0;
	const deps: TurnDeps = {
		memory: notes,
		models: hub({ "p:m": model }, [entry("p:m", { context, max_output: 100 })]),
		gate,
		store,
		emit: (e) => void store.recordEvent(e),
		env: {} as Env,
		newId: () => `id${++n}`,
		now: () => "",
	};
	return { deps, store, notes, model };
}
const spec = AgentSpec.parse({ name: "a", instructions: "help", capabilities: ["memory"] });
const prompt = (model: MockLanguageModelV4, i: number) => JSON.stringify(model.doStreamCalls[i]?.prompt);

describe("memory", () => {
	it("saves a note through the tool without asking, and recalls it in a later run", async () => {
		const { deps, store, notes, model } = setup([call(["remember", { note: "The person's dog is called Biscuit." }]), say("Noted."), say("Biscuit!")]);
		store.append({ id: "u1", threadId: "t", message: { role: "user", content: "Remember my dog is Biscuit." }, createdAt: "" });
		await runAgent(deps, spec, "t", "chat");
		expect(notes.notes.map((n) => n.text)).toEqual(["The person's dog is called Biscuit."]);
		store.append({ id: "u2", threadId: "t", message: { role: "user", content: "What is my dog called?" }, createdAt: "" });
		await runAgent(deps, spec, "t", "chat");
		expect(prompt(model, 2)).toContain("Notes you saved earlier");
		expect(prompt(model, 2)).toContain("Biscuit");
	});
	it("recalls nothing for an agent without the memory capability", async () => {
		const { deps, store, notes, model } = setup([say("Hi.")]);
		notes.remember("The person's dog is called Biscuit.");
		store.append({ id: "u", threadId: "t", message: { role: "user", content: "my dog?" }, createdAt: "" });
		await runAgent(deps, AgentSpec.parse({ name: "b", instructions: "x", capabilities: [] }), "t", "chat");
		expect(prompt(model, 0)).not.toContain("Biscuit");
	});
	it("summarises chat that no longer fits, once, and leaves it out afterwards", async () => {
		const { deps, store, notes, model } = setup([say("ok"), say("ok again")], 700);
		for (let i = 0; i < 6; i++) {
			store.append({ id: `u${i}`, threadId: "t", message: { role: "user", content: `old question ${i} ${"x".repeat(300)}` }, createdAt: "" });
			store.append({ id: `a${i}`, threadId: "t", message: { role: "assistant", content: `old answer ${i}` }, createdAt: "" });
		}
		store.append({ id: "now", threadId: "t", message: { role: "user", content: "latest question" }, createdAt: "" });
		await runAgent(deps, spec, "t", "chat");
		expect(model.doGenerateCalls).toHaveLength(1);
		expect(notes.summary("t")?.summary).toContain("short answers");
		expect(prompt(model, 0)).toContain("Summary of the earlier conversation");
		expect(prompt(model, 0)).not.toContain("old question 0");
		store.append({ id: "next", threadId: "t", message: { role: "user", content: "and now?" }, createdAt: "" });
		await runAgent(deps, spec, "t", "chat");
		expect(model.doGenerateCalls).toHaveLength(1);
		expect(prompt(model, 1)).toContain("short answers");
	});
});
