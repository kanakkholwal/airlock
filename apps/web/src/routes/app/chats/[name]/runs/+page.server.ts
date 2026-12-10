import { error } from "@sveltejs/kit";
import { cloudFetch } from "#lib/server/cloud.js";
import type { RunSummary } from "#lib/app/types.js";

export const load = async (event) => {
  const { agents } = await event.parent();
  const agent = agents.find((a) => a.name === event.params.name);
  if (!agent) error(404, "That agent is gone.");
  const res = await cloudFetch(event, `/api/agents/${encodeURIComponent(agent.name)}/runs`);
  if (!res.ok) error(502, "Could not load this agent's runs.");
  const { runs } = (await res.json()) as { runs: RunSummary[] };
  return { agent, runs };
};
