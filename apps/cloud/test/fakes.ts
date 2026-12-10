import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import type { RunEvent } from "../src/contracts/events";
import type { StoredMessage } from "../src/contracts/message";
import type { CatalogEntry } from "../src/contracts/model";
import type { ModelHub } from "../src/harness/router";
import type { ApprovalRecord, MemoryNote, MemoryStore, RunRecord, ThreadStore } from "../src/ports";

/** Records `entry` in `log` and returns `value`: for fakes that must say they ran. */
export function logged<T>(log: unknown[], entry: unknown, value: T): T {
	log.push(entry);
	return value;
}

export const entry = (ref: string, o: Partial<CatalogEntry> = {}): CatalogEntry => ({
	ref,
	name: ref,
	context: 8000,
	max_context: 8000,
	max_output: 1000,
	caps: ["tools", "json"],
	speed: 3,
	intelligence: 3,
	price: { in_per_mtok: 1, out_per_mtok: 1 },
	paid_plan: false,
	trains_on_data: false,
	evaluated: true,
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

/** Notes matched by any shared word, like the FTS5 store but in memory. */
export function memoryNotes(): MemoryStore & { notes: MemoryNote[]; summaries: Map<string, { summary: string; throughId: string }> } {
	const notes: MemoryNote[] = [];
	const summaries = new Map<string, { summary: string; throughId: string }>();
	const words = (t: string) => new Set(t.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);
	return {
		notes,
		summaries,
		remember: (text) => {
			const id = `n${notes.length + 1}`;
			notes.push({ id, text, createdAt: "" });
			return id;
		},
		recall: (query, limit) => {
			const q = words(query);
			return notes.filter((n) => [...words(n.text)].some((w) => q.has(w))).slice(0, limit);
		},
		list: (limit) => notes.slice(-limit).reverse(),
		forget: (id) => {
			const i = notes.findIndex((n) => n.id === id);
			if (i >= 0) notes.splice(i, 1);
			return i >= 0;
		},
		summary: (t) => summaries.get(t) ?? null,
		saveSummary: (t, summary, throughId) => void summaries.set(t, { summary, throughId }),
	};
}
