import { describe, expect, it } from "vitest";
import { mcpToolName, runAgent, type TurnDeps } from "../src/harness/agent";
import { effectFromHints } from "../src/harness/permissions";
import { AgentSpec } from "../src/harness/spec";
import { harness } from "../src/plugins";
import type { McpTools } from "../src/ports";
import { call, entry, hub, logged, memoryStore, mockModel, type Script, say } from "./fakes";

const calls: string[] = [];
const mcp: McpTools = {
	tools: [
		{ serverId: "docs", name: "search_docs", description: "Search docs", inputSchema: { type: "object", properties: { query: { type: "string" } } }, annotations: { readOnlyHint: true } },
		{ serverId: "chat", name: "post_message", description: "Post a message", inputSchema: { type: "object", properties: { text: { type: "string" } } } },
	],
	call: async (serverId, name, args) => logged(calls, `${serverId}.${name}`, `result for ${JSON.stringify(args)}`),
};

function run(script: Script[], spec: Record<string, unknown>) {
	calls.length = 0;
	const model = mockModel(script);
	const store = memoryStore();
	let n = 0;
	const deps: TurnDeps = {
		mcp,
		models: hub({ "p:m": model }, [entry("p:m")]),
		gate: harness,
		store,
		emit: (e) => void store.recordEvent(e),
		env: {} as Env,
		newId: () => `id${++n}`,
		now: () => "",
	};
	store.append({ id: "u", threadId: "t", message: { role: "user", content: "go" }, createdAt: "" });
	const result = runAgent(deps, AgentSpec.parse({ name: "a", instructions: "x", capabilities: ["mcp"], ...spec }), "t", "chat");
	return { result, store, model };
}

describe("MCP tools", () => {
	it("judge effects from the server's hints, unknown meaning outbound", () => {
		expect(effectFromHints({ readOnlyHint: true })).toBe("read");
		expect(effectFromHints({ readOnlyHint: true, openWorldHint: true })).toBe("web");
		expect(effectFromHints({ openWorldHint: false })).toBe("write");
		expect(effectFromHints(undefined)).toBe("outbound");
		expect(mcpToolName("my server", "do.thing")).toBe("mcp_my_server_do_thing");
	});
	it("mcp is a capability a spec may name", () => {
		expect(harness.unknownCapabilities(AgentSpec.parse({ name: "a", instructions: "x", capabilities: ["mcp"] }))).toEqual([]);
	});
	it("a read-only tool runs and its output reaches the model as outside data", async () => {
		const { result, model } = run([call(["mcp_docs_search_docs", { query: "durable objects" }]), say("done")], {});
		await result;
		expect(calls).toEqual(["docs.search_docs"]);
		expect(JSON.stringify(model.doStreamCalls[1]?.prompt)).toContain('<tool_output tool=\\"mcp_docs_search_docs\\">');
	});
	it("an unannotated tool waits for approval at basic, and is refused at read-only", async () => {
		const basic = run([call(["mcp_chat_post_message", { text: "hi" }])], {});
		expect((await basic.result).status).toBe("waiting");
		expect(calls).toEqual([]);
		const readOnly = run([call(["mcp_chat_post_message", { text: "hi" }]), say("ok")], { permission: "read-only" });
		await readOnly.result;
		expect(calls).toEqual([]);
		expect(readOnly.store.events.find((e) => e.type === "permission.decided")).toMatchObject({ tool: "mcp_chat_post_message", decision: "deny" });
	});
	it("the prompt names the MCP tools, so the model does not think it has none", async () => {
		const { result, model } = run([say("hi")], {});
		await result;
		const sent = JSON.stringify(model.doStreamCalls[0]?.prompt);
		expect(sent).toContain("mcp_docs_search_docs");
		expect(sent).not.toContain("You have no tools");
	});
	it("an agent without the mcp capability sees no MCP tools", async () => {
		const { result, model } = run([say("hi")], { capabilities: [] });
		await result;
		expect(JSON.stringify(model.doStreamCalls[0]?.tools ?? [])).not.toContain("mcp_");
	});
});
