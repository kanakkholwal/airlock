import { createAI } from "agents/models/ai-sdk";
import type { ModelHub } from "../../harness/router";
import { createHub } from "./hub";

/**
 * Every Cloudflare call goes through the binding and AI Gateway (`AI_GATEWAY_ID`, else the
 * auto-created `default`): logs, cost, caching. `workers-ai:@cf/...` and `gateway:<author>/<model>`
 * (third-party, unified billing) both resolve through Cloudflare's createAI.
 */
export function modelsFor(env: Env): ModelHub {
	const ai = createAI({ binding: env.AI, gateway: { id: env.AI_GATEWAY_ID?.trim() || "default" } });
	return createHub(env, (model, call) =>
		ai.languageModel(model, { gateway: { metadata: call.metadata }, ...(call.affinity ? { sessionAffinity: call.affinity } : {}) }),
	);
}
