import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import type { RunEvent } from "../src/contracts/events";
import type { StoredMessage } from "../src/contracts/message";
import type { CatalogEntry } from "../src/contracts/model";
import type { ModelHub } from "../src/harness/router";
import type { ApprovalRecord, RunRecord, ThreadStore } from "../src/ports";

export const entry = (ref: string, o: Partial<CatalogEntry> = {}): CatalogEntry => ({
	ref,
	name: ref,
	context: 8000,
	max_output: 1000,
	caps: ["tools", "json"],
	speed: 3,
	intelligence: 3,
	price: { in_per_mtok: 1, out_per_mtok: 1 },
	paid_plan: false,
	trains_on_data: false,
	...o,
});

const usage = (input: number, output: number) => ({
	inputTokens: { total: input, noCache: input, cacheRead: 0, cacheWrite: 0 },
	outputTokens: { total: output, text: output, reasoning: 0 },
});
const finish = (reason: "stop" | "tool-calls", input = 10, output = 10): LanguageModelV4StreamPart => ({
	type: "finish",
	usage: usage(input, output),
	finishReason: { unified: reason, raw: reason },
});
const stream = (chunks: LanguageModelV4StreamPart[]) => ({
	stream: simulateReadableStream<LanguageModelV4StreamPart>({ chunks: [{ type: "stream-start", warnings: [] }, ...chunks], initialDelayInMs: null, chunkDelayInMs: null }),
});

export type Script = ReturnType<typeof stream>;

export const say = (text: string, input = 10, output = 10): Script =>
	stream([{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: text }, { type: "text-end", id: "t" }, finish("stop", input, output)]);

let calls = 0;
export const call = (...tools: [string, unknown?][]): Script =>
	stream([
		...tools.map(([toolName, input]): LanguageModelV4StreamPart => ({
			type: "tool-call",
			toolCallId: `call_${++calls}`,
			toolName,
			input: JSON.stringify(input ?? {}),
		})),
		finish("tool-calls"),
	]);

export const failing = (message: string): Script => stream([{ type: "error", error: new Error(message) }]);

export function mockModel(script: Script[]) {
	return new MockLanguageModelV4({ doStream: script });
}

/** One mock per catalog ref, so a test can see which leg answered. */
export function hub(models: Record<string, MockLanguageModelV4>, catalog: CatalogEntry[]): ModelHub {
	return {
		catalog,
		has: () => true,
		build: (e) => {
			const m = models[e.ref];
			if (!m) throw new Error(`no mock for ${e.ref}`);
			return m;
		},
	};
}

export function memoryStore(): ThreadStore & { messages: StoredMessage[]; runs: Map<string, RunRecord>; approvals: Map<string, ApprovalRecord>; events: RunEvent[] } {
	const messages: StoredMessage[] = [];
	const runs = new Map<string, RunRecord>();
	const approvals = new Map<string, ApprovalRecord>();
	const events: RunEvent[] = [];
	return {
		messages,
		runs,
		approvals,
		events,
		append: (m) => void messages.push(structuredClone(m)),
		history: (t, limit) => messages.filter((m) => m.threadId === t).slice(-limit),
		saveRun: (r) => void runs.set(r.id, { ...r }),
		recordEvent: (e) => events.push(e),
		approval: (id) => approvals.get(id),
		approvalForCall: (t, c) => [...approvals.values()].findLast((a) => a.threadId === t && a.toolCallId === c),
		saveApproval: (a) => void approvals.set(a.approvalId, { ...a }),
		pendingApprovals: (t) => [...approvals.values()].filter((a) => a.threadId === t && a.status === "pending"),
		approvalStates: (t) => new Map([...approvals.values()].filter((a) => a.threadId === t).map((a) => [a.approvalId, a.status])),
	};
}
