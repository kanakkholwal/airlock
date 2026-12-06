import type { AgentSummary } from "#lib/app/types.js";
import { cloudJson } from "#lib/server/cloud.js";

export const prerender = false;

export const load = async (event) => {
  event.depends("app:agents");
  const { agents } = await cloudJson<{ agents: AgentSummary[] }>(event, "/api/agents");
  return { user: event.locals.user, agents };
};
