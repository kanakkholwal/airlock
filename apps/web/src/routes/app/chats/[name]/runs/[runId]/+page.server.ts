import { error } from "@sveltejs/kit";
import type { AgentActivity } from "@airlock/ui/components/agents/run-inspector/index.js";
import { cloudFetch } from "#lib/server/cloud.js";

export const load = async (event) => {
  const { agents } = await event.parent();
  const agent = agents.find((a) => a.name === event.params.name);
  if (!agent) error(404, "That agent is gone.");
  const path = `/api/agents/${encodeURIComponent(agent.name)}/runs/${encodeURIComponent(event.params.runId)}/activity`;
  const res = await cloudFetch(event, path);
  if (res.status === 404) error(404, "That run is gone.");
  if (!res.ok) error(502, "Could not load this run.");
  return { agent, run: (await res.json()) as AgentActivity };
};
