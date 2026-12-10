import { describe, expect, it } from "vitest";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { simulateReadableStream, wrapLanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { parseTextToolCalls, toolSalvageMiddleware } from "../src/harness/salvage";

const tools = new Set(["delegate", "web_search", "read_page"]);

describe("parseTextToolCalls", () => {
	it("reads the forms seen live on Workers AI", () => {
		expect(parseTextToolCalls('web_search.call(query="Cloudflare Workers AI recent news")', tools)).toEqual([
			{ toolName: "web_search", input: { query: "Cloudflare Workers AI recent news" } },
		]);
		expect(parseTextToolCalls('[web_search(query="Cloudflare Workers AI update", limit="5")]', tools)).toEqual([
			{ toolName: "web_search", input: { query: "Cloudflare Workers AI update", limit: "5" } },
		]);
		expect(parseTextToolCalls('delegate(tasks=[{"task": "news A", "tier": "fast"}, {"task": "news B"}])', tools)).toEqual([
			{ toolName: "delegate", input: { tasks: [{ task: "news A", tier: "fast" }, { task: "news B" }] } },
		]);
	});
	it("reads JSON forms, python tags, single quotes and several calls", () => {
		expect(parseTextToolCalls('<|python_tag|>{"name": "read_page", "parameters": {"url": "https://a.b"}}', tools)).toEqual([
			{ toolName: "read_page", input: { url: "https://a.b" } },
		]);
		expect(parseTextToolCalls("read_page(url='https://a.b/it''s'), web_search(query='x', limit=2, exact=True)", tools)).toBeNull();
		expect(parseTextToolCalls("read_page(url='https://a.b'), web_search(query='x', limit=2, exact=True)", tools)).toEqual([
			{ toolName: "read_page", input: { url: "https://a.b" } },
			{ toolName: "web_search", input: { query: "x", limit: 2, exact: true } },
		]);
	});
	it("leaves ordinary text and unknown tools alone", () => {
		expect(parseTextToolCalls("Here is a summary (with brackets) of the news.", tools)).toBeNull();
		expect(parseTextToolCalls('launch_rocket(target="moon")', tools)).toBeNull();
		expect(parseTextToolCalls('{"name": "launch_rocket", "parameters": {}}', tools)).toBeNull();
	});
});

describe("toolSalvageMiddleware stream", () => {
	const tool = { type: "function" as const, name: "web_search", inputSchema: { type: "object" as const } };
	const run = async (deltas: string[], withTools = true) => {
		const chunks: LanguageModelV4StreamPart[] = [
			{ type: "stream-start", warnings: [] },
			{ type: "text-start", id: "t" },
			...deltas.map((delta): LanguageModelV4StreamPart => ({ type: "text-delta", id: "t", delta })),
			{ type: "text-end", id: "t" },
			{ type: "finish", usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } }, finishReason: { unified: "stop", raw: "stop" } },
		];
		const model = wrapLanguageModel({
			model: new MockLanguageModelV4({ doStream: { stream: simulateReadableStream({ chunks, initialDelayInMs: null, chunkDelayInMs: null }) } }),
			middleware: toolSalvageMiddleware,
		});
		const out = await model.doStream({ prompt: [], ...(withTools ? { tools: [tool] } : {}) });
		const parts: LanguageModelV4StreamPart[] = [];
		for await (const p of out.stream as unknown as AsyncIterable<LanguageModelV4StreamPart>) parts.push(p);
		return parts;
	};
	const deltas = (parts: LanguageModelV4StreamPart[]) => parts.flatMap((p) => (p.type === "text-delta" ? [p.delta] : []));

	it("keeps a short answer whole", async () => {
		expect(deltas(await run(["Hello", " world"])).join("")).toBe("Hello world");
	});
	it("streams a long answer before it ends, holding back only a short tail", async () => {
		const parts = await run(["a".repeat(80), "b".repeat(80), "c".repeat(80)]);
		expect(deltas(parts).length).toBeGreaterThan(1);
		expect(deltas(parts).join("")).toBe("a".repeat(80) + "b".repeat(80) + "c".repeat(80));
	});
	it("releases prose that only mentions a tool", async () => {
		const text = "You could use web_search later, or web pages in general, to learn more about this.";
		expect(deltas(await run([text.slice(0, 20), text.slice(20)])).join("")).toBe(text);
	});
	it("turns a call printed after prose into a real call and keeps only the prose", async () => {
		const parts = await run(["The newest posts are A and B. ", "Let me check the first: ", '[web_search(query="A")]']);
		expect(deltas(parts).join("")).toBe("The newest posts are A and B. Let me check the first: ");
		expect(parts.find((p) => p.type === "tool-call")).toMatchObject({ toolName: "web_search", input: '{"query":"A"}' });
		expect(parts.at(-1)).toMatchObject({ finishReason: { unified: "tool-calls" } });
	});
	it("reads a call inside a code fence", async () => {
		const parts = await run(["```json\n", '{"name": "web_search", "parameters": {"query": "B"}}', "\n```"]);
		expect(deltas(parts)).toEqual([]);
		expect(parts.find((p) => p.type === "tool-call")).toMatchObject({ toolName: "web_search", input: '{"query":"B"}' });
	});
	it("turns a call split across deltas into a tool call and hides its text", async () => {
		const parts = await run(["web_search(query=", '"cats")']);
		expect(deltas(parts)).toEqual([]);
		expect(parts.find((p) => p.type === "tool-call")).toMatchObject({ toolName: "web_search", input: '{"query":"cats"}' });
		expect(parts.at(-1)).toMatchObject({ type: "finish", finishReason: { unified: "tool-calls" } });
	});
	it("gives back JSON-looking text that is not a call", async () => {
		expect(deltas(await run(['{"note": "just data"}'])).join("")).toBe('{"note": "just data"}');
	});
	it("does nothing when no tools are offered", async () => {
		expect(deltas(await run(['web_search(query="x")'], false))).toEqual(['web_search(query="x")']);
	});
});
