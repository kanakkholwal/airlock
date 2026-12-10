import type { LanguageModelV4 } from "@ai-sdk/provider";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { CATALOG, type CatalogEntry, LOCAL_MODELS, splitRef } from "../../contracts/model";
import type { ModelHub } from "../../harness/router";

type Call = { metadata: Record<string, string>; affinity?: string };

/**
 * Decision (architecture): a Worker cannot reach localhost, so a local model is any OpenAI-compatible
 * server the person exposes (Cloudflare Tunnel to llama-server or Ollama). Its ratings, window and
 * memory come from the shared local catalog when `LOCAL_LLM_MODEL` is one of its ids; price is 0.
 */
function localEntry(env: Partial<Env>): CatalogEntry | null {
	if (!env.LOCAL_LLM_URL || !env.LOCAL_LLM_MODEL) return null;
	const known = LOCAL_MODELS.find((m) => m.id === env.LOCAL_LLM_MODEL);
	return {
		ref: `local:${env.LOCAL_LLM_MODEL}`,
		name: `${known?.name ?? env.LOCAL_LLM_MODEL} (your computer)`,
		context: Number(env.LOCAL_LLM_CONTEXT) || known?.context || 8192,
		max_context: known?.max_context ?? (Number(env.LOCAL_LLM_CONTEXT) || 8192),
		max_output: 2048,
		// Unknown models are assumed to call tools; the router falls back to cloud when they cannot.
		caps: known?.caps ?? ["tools"],
		speed: known?.speed ?? 3,
		intelligence: known?.intelligence ?? 3,
		price: { in_per_mtok: 0, out_per_mtok: 0 },
		paid_plan: false,
		trains_on_data: false,
		evaluated: false,
		local: { memoryBytes: known?.profile.memory_bytes ?? 0 },
		...(known ? { profile: { cost: known.profile.cost, smartness: known.profile.smartness, heaviness: known.profile.heaviness } } : {}),
	};
}

/** `cloud` builds `workers-ai:` and `gateway:` models; kept as a parameter so this file runs outside workerd. */
export function createHub(env: Partial<Env>, cloud: (model: string, call: Call) => LanguageModelV4): ModelHub {
	const local = localEntry(env);
	const localProvider =
		local && env.LOCAL_LLM_URL
			? createOpenAICompatible({ name: "local", baseURL: env.LOCAL_LLM_URL.replace(/\/+$/, ""), apiKey: env.LOCAL_LLM_KEY })
			: null;
	// Decision (product): paid-plan models fail on a free account, so they are hidden until WORKERS_PAID=true.
	const cloudModels = env.WORKERS_PAID === "true" ? CATALOG : CATALOG.filter((e) => !e.paid_plan);
	return {
		catalog: local ? [...cloudModels, local] : cloudModels,
		has: (provider) => provider === "workers-ai" || provider === "gateway" || (provider === "local" && localProvider !== null),
		build(entry, call) {
			const { provider, model } = splitRef(entry.ref);
			return provider === "local" && localProvider ? localProvider.chatModel(model) : cloud(model, call);
		},
	};
}
