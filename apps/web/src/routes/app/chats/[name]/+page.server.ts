import { error } from "@sveltejs/kit";
import { cloudFetch } from "#lib/server/cloud.js";
import type { ChatTurn } from "#lib/app/types.js";

export const load = async (event) => {
  const { agents } = await event.parent();
  const agent = agents.find((a) => a.name === event.params.name);
  if (!agent) error(404, "That agent is gone.");
  const res = await cloudFetch(event, `/api/agents/${encodeURIComponent(agent.name)}/messages`);
  if (!res.ok) error(502, "Could not load this conversation.");
  const { messages } = (await res.json()) as { messages: ChatTurn[] };
  return { agent, messages };
};
