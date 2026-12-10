import { agentIndex, agentKey } from "./adapters/store/agent-index";

/** `agents+daily-briefing@example.com` or `daily-briefing@agents.example.com` both name the agent. */
export function agentNameFrom(to: string): string | null {
	const [local = "", domain = ""] = to.toLowerCase().split("@");
	const tagged = local.match(/^[^+]+\+([a-z0-9][a-z0-9-]{0,59})$/)?.[1];
	if (tagged) return tagged;
	return domain.startsWith("agents.") && /^[a-z0-9][a-z0-9-]{0,59}$/.test(local) ? local : null;
}

/** The sender address alone, lower-cased: `"Me" <me@x.com>` and `me@x.com` match the same account. */
export const bareAddress = (from: string) => (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase();

export type Routing = { ok: true; agentId: string } | { ok: false; reason: string };

/**
 * Decision (product): only the account owner can start an agent by email, and only an agent they
 * own. Anything else is rejected at the edge, so a stranger's mail never reaches a model.
 */
export async function routeInbound(env: Pick<Env, "DB">, from: string, to: string): Promise<Routing> {
	const name = agentNameFrom(to);
	if (!name) return { ok: false, reason: "No agent is named in this address." };
	const user = await env.DB.prepare("SELECT id FROM user WHERE lower(email) = ?").bind(bareAddress(from)).first<{ id: string }>();
	if (!user) return { ok: false, reason: "This address does not accept mail from you." };
	if (!(await agentIndex(env.DB).owns(user.id, name))) return { ok: false, reason: `There is no agent named ${name}.` };
	return { ok: true, agentId: agentKey(user.id, name) };
}
