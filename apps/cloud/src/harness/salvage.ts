import type { LanguageModelV4CallOptions, LanguageModelV4Content, LanguageModelV4StreamPart } from "@ai-sdk/provider";
import type { LanguageModelMiddleware } from "ai";

export interface TextCall {
	toolName: string;
	input: unknown;
}

const PY_LITERALS: Record<string, string> = { True: "true", False: "false", None: "null" };

/** Python-style call arguments (`k=v, k2=[{'a': 1}]`) as a JSON object string, or null when it is not that. */
function pyArgsToJson(src: string): string | null {
	let out = "";
	let i = 0;
	while (i < src.length) {
		const c = src[i] as string;
		if (c === '"' || c === "'") {
			let j = i + 1;
			let s = "";
			while (j < src.length && src[j] !== c) {
				if (src[j] === "\\") {
					s += src.slice(j, j + 2);
					j += 2;
				} else {
					s += src[j];
					j++;
				}
			}
			if (j >= src.length) return null;
			out += c === "'" ? `"${s.replace(/\\'/g, "'").replace(/(?<!\\)"/g, '\\"')}"` : `"${s}"`;
			i = j + 1;
			continue;
		}
		if (/[A-Za-z_]/.test(c)) {
			const word = src.slice(i).match(/^[A-Za-z_]\w*/)?.[0] ?? c;
			const after = src.slice(i + word.length).match(/^\s*=(?!=)/);
			if (after) {
				out += `"${word}":`;
				i += word.length + after[0].length;
			} else {
				out += PY_LITERALS[word] ?? word;
				i += word.length;
			}
			continue;
		}
		out += c;
		i++;
	}
	return `{${out}}`;
}

/** Index just past the `)` that closes the `(` at `open`, skipping quoted text. */
function closing(text: string, open: number): number {
	let depth = 0;
	for (let i = open; i < text.length; i++) {
		const c = text[i];
		if (c === '"' || c === "'") {
			for (i++; i < text.length && text[i] !== c; i++) if (text[i] === "\\") i++;
		} else if (c === "(") depth++;
		else if (c === ")" && --depth === 0) return i + 1;
	}
	return -1;
}

function fromJson(value: unknown, tools: ReadonlySet<string>): TextCall[] | null {
	const items = Array.isArray(value) ? value : [value];
	const calls: TextCall[] = [];
	for (const item of items) {
		if (!item || typeof item !== "object") return null;
		const o = item as { name?: unknown; parameters?: unknown; arguments?: unknown; function?: { name?: unknown; arguments?: unknown } };
		const name = o.function?.name ?? o.name;
		let input = o.function?.arguments ?? o.parameters ?? o.arguments ?? {};
		if (typeof name !== "string" || !tools.has(name)) return null;
		if (typeof input === "string") {
			try {
				input = JSON.parse(input);
			} catch {
				return null;
			}
		}
		calls.push({ toolName: name, input });
	}
	return calls.length ? calls : null;
}

/**
 * Tool calls a model wrote as text instead of calling (seen on Workers AI Llama 3.3 and 4 Scout):
 * `name(k=v)`, `name.call(k=v)`, `[a(..), b(..)]`, `{"name": .., "parameters": ..}`, `<|python_tag|>`.
 * Only offered tools count; anything else stays text.
 */
export function parseTextToolCalls(raw: string, tools: ReadonlySet<string>): TextCall[] | null {
	let text = raw
		.trim()
		.replace(/^<\|python_tag\|>/, "")
		.replace(/^```(?:json|python)?\s*([\s\S]*?)\s*```$/, "$1")
		.trim();
	if (text.startsWith("{") || (text.startsWith("[") && /^\[\s*\{/.test(text))) {
		try {
			return fromJson(JSON.parse(text), tools);
		} catch {
			return null;
		}
	}
	if (text.startsWith("[") && text.endsWith("]")) text = text.slice(1, -1).trim();
	const calls: TextCall[] = [];
	while (text) {
		const head = text.match(/^([A-Za-z_]\w*)(?:\.call)?\s*\(/);
		if (!head?.[1] || !tools.has(head[1])) return null;
		const end = closing(text, head[0].length - 1);
		if (end < 0) return null;
		const json = pyArgsToJson(text.slice(head[0].length, end - 1));
		try {
			calls.push({ toolName: head[1], input: json ? JSON.parse(json) : {} });
		} catch {
			return null;
		}
		text = text.slice(end).replace(/^\s*[,;]?\s*/, "");
	}
	return calls.length ? calls : null;
}

const toolNames = (opts: LanguageModelV4CallOptions) => new Set((opts.tools ?? []).flatMap((t) => (t.type === "function" ? [t.name] : [])));

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Where a printed tool call begins in `text`, or -1. Covers every form `parseTextToolCalls` reads. */
function callStart(text: string, tools: ReadonlySet<string>): number {
	if (!tools.size) return -1;
	const names = [...tools].map(escapeRegex).join("|");
	const start = new RegExp(
		[
			/<\|python_tag\|>/.source,
			"```" + String.raw`(?:json|python|tool_code)?\s*(?:\[\s*)?(?:\{|(?:${names})\b)`,
			String.raw`\[\s*(?:${names})(?:\.call)?\s*\(`,
			String.raw`(?<![\w.])(?:${names})(?:\.call)?\s*\(`,
			/\{\s*"(?:name|type|function)"\s*:/.source,
		].join("|"),
	);
	return text.search(start);
}

/** For checks outside the stream (evals): does this finished text still hold a printed call? */
export const containsPrintedCall = (text: string, tools: ReadonlySet<string>) => callStart(text, tools) >= 0;

/** Prose before the first printed call, and the calls, when the rest of the text is only calls. */
function splitTextCalls(text: string, tools: ReadonlySet<string>): { prose: string; calls: TextCall[] } | null {
	const at = callStart(text, tools);
	if (at < 0) return null;
	const calls = parseTextToolCalls(text.slice(at).replace(/[\s.]+$/, ""), tools);
	return calls ? { prose: text.slice(0, at).trimEnd(), calls } : null;
}

let salvaged = 0;
const callPart = (c: TextCall): LanguageModelV4StreamPart => ({
	type: "tool-call",
	toolCallId: `salvaged_${Date.now().toString(36)}_${++salvaged}`,
	toolName: c.toolName,
	input: JSON.stringify(c.input ?? {}),
});

/**
 * Decision (product, user 2026-12-10): a tool call is never shown or stored as text. Free Workers AI
 * models sometimes print a call instead of making it, alone or after prose. Text streams with a short
 * delay; from where a call could begin it is held, and at the end becomes real calls or is released.
 */
export const toolSalvageMiddleware: LanguageModelMiddleware = {
	async wrapGenerate({ doGenerate, params }) {
		const out = await doGenerate();
		const tools = toolNames(params);
		if (!tools.size || out.content.some((p) => p.type === "tool-call")) return out;
		const text = out.content.map((p) => (p.type === "text" ? p.text : "")).join("");
		const split = splitTextCalls(text, tools);
		if (!split) return out;
		const content: LanguageModelV4Content[] = [
			...out.content.filter((p) => p.type !== "text"),
			...(split.prose ? [{ type: "text" as const, text: split.prose }] : []),
			...split.calls.map((c) => callPart(c) as LanguageModelV4Content),
		];
		return { ...out, content, finishReason: { unified: "tool-calls", raw: out.finishReason.raw } };
	},
	async wrapStream({ doStream, params }) {
		const tools = toolNames(params);
		const out = await doStream();
		if (!tools.size) return out;
		// Longest text that could still grow into a call start, e.g. "```python\n[web_search".
		const lookback = Math.max(...[...tools].map((t) => t.length)) + 24;
		let id = "salvage";
		let opened = false;
		let pending = "";
		let held: string | null = null;
		let sawCall = false;
		const stream = out.stream.pipeThrough(
			new TransformStream<LanguageModelV4StreamPart, LanguageModelV4StreamPart>({
				transform(part, c) {
					const emit = (text: string) => {
						if (!text) return;
						if (!opened) c.enqueue({ type: "text-start", id });
						opened = true;
						c.enqueue({ type: "text-delta", id, delta: text });
					};
					const close = () => {
						if (opened) c.enqueue({ type: "text-end", id });
						opened = false;
					};
					if (part.type === "text-start") {
						id = part.id;
						return;
					}
					if (part.type === "text-end") return;
					if (part.type === "text-delta") {
						if (held !== null) {
							held += part.delta;
							return;
						}
						pending += part.delta;
						const at = callStart(pending, tools);
						if (at >= 0) {
							emit(pending.slice(0, at));
							held = pending.slice(at);
							pending = "";
						} else if (pending.length > lookback) {
							emit(pending.slice(0, pending.length - lookback));
							pending = pending.slice(pending.length - lookback);
						}
						return;
					}
					if (part.type === "tool-call") sawCall = true;
					if (part.type !== "finish") return c.enqueue(part);
					const calls = held !== null && !sawCall ? parseTextToolCalls(held.replace(/[\s.]+$/, ""), tools) : null;
					if (calls) {
						close();
						for (const call of calls) c.enqueue(callPart(call));
						return c.enqueue({ ...part, finishReason: { unified: "tool-calls", raw: part.finishReason.raw } });
					}
					emit(held ?? "");
					emit(pending);
					held = null;
					pending = "";
					close();
					c.enqueue(part);
				},
			}),
		);
		return { ...out, stream };
	},
};
