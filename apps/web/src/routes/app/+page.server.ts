import { fail } from "@sveltejs/kit";
import { cloudFetch, cloudJson } from "#lib/server/cloud.js";
import type { AgentSummary } from "#lib/app/types.js";

export const load = async (event) => {
  const { agents } = await event.parent();
  const templates = await cloudJson<Record<string, Omit<AgentSummary, "createdAt" | "lastMessage" | "lastAt">>>(event, "/api/templates");
  const have = new Set(agents.map((a) => a.name));
  return { templates: Object.values(templates).filter((t) => !have.has(t.name)) };
};

export const actions = {
  add: async (event) => {
    const form = await event.request.formData();
    const spec = form.get("spec");
    if (typeof spec !== "string") return fail(400, { error: "Pick a template." });
    const res = await cloudFetch(event, "/api/agents", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: spec,
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      return fail(res.status, { error: body?.error ?? "Could not add that agent." });
    }
    const created = (await res.json()) as { name: string };
    return { added: created.name };
  },
};
