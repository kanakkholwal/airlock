import type { LanguageModelV4, LanguageModelV4CallOptions, LanguageModelV4StreamPart } from "@ai-sdk/provider";

export interface FallbackHooks {
	onAttempt?(ref: string, attempt: number): void;
	onFallback?(from: string, to: string, reason: string): void;
}

interface Leg {
	ref: string;
	model: LanguageModelV4;
}

/** Parts that carry no output; a failure after only these is still safe to retry on the next leg. */
const PREAMBLE = new Set<LanguageModelV4StreamPart["type"]>(["stream-start", "response-metadata", "raw", "ping"]);

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

/**
 * Decision (architecture): our own chain, not createAI's `fallback`, because a leg may be a local
 * model behind a tunnel, which AI Gateway's routing cannot reach. A leg is abandoned only before it
 * produced output; after that, its error belongs to the run.
 */
export function withFallback(legs: readonly Leg[], hooks: FallbackHooks = {}): LanguageModelV4 {
	const first = legs[0];
	if (!first) throw new Error("A model route needs at least one model.");

	async function tryLegs<T>(opts: LanguageModelV4CallOptions, attempt: (leg: Leg) => Promise<T>): Promise<T> {
		let lastError: unknown;
		for (const [i, leg] of legs.entries()) {
			hooks.onAttempt?.(leg.ref, i + 1);
			try {
				return await attempt(leg);
			} catch (e) {
				if (opts.abortSignal?.aborted) throw e;
				lastError = e;
				const next = legs[i + 1];
				if (next) hooks.onFallback?.(leg.ref, next.ref, message(e));
			}
		}
		throw lastError;
	}

	return {
		specificationVersion: "v4",
		provider: "airlock",
		modelId: first.ref,
		supportedUrls: {},
		doGenerate: (opts) =>
			tryLegs(opts, async (leg) => {
				const out = await leg.model.doGenerate(opts);
				return { ...out, response: { ...out.response, modelId: leg.ref } };
			}),
		doStream: (opts) =>
			tryLegs(opts, async (leg) => {
				const out = await leg.model.doStream(opts);
				const reader = out.stream.getReader();
				const held: LanguageModelV4StreamPart[] = [];
				for (;;) {
					const { done, value } = await reader.read();
					if (done) break;
					if (value.type === "error") {
						void reader.cancel();
						throw value.error instanceof Error ? value.error : new Error(message(value.error));
					}
					held.push(value);
					if (!PREAMBLE.has(value.type)) break;
				}
				const tag = (p: LanguageModelV4StreamPart): LanguageModelV4StreamPart => (p.type === "response-metadata" ? { ...p, modelId: leg.ref } : p);
				const stream = new ReadableStream<LanguageModelV4StreamPart>({
					start(c) {
						c.enqueue({ type: "response-metadata", modelId: leg.ref });
						for (const p of held) c.enqueue(tag(p));
					},
					async pull(c) {
						const { done, value } = await reader.read();
						if (done) c.close();
						else c.enqueue(tag(value));
					},
					cancel: (reason) => reader.cancel(reason),
				});
				return { ...out, stream };
			}),
	};
}
