import { fail } from "@sveltejs/kit";
import { cloudFetch, cloudJson } from "#lib/server/cloud.js";

interface Spec {
  name: string;
  instructions: string;
  capabilities: string[];
  schedule?: string;
}

export const load = async (event) => {
  const [agents, templates, caps] = await Promise.all([
    cloudJson<{ agents: Spec[] }>(event, "/api/agents"),
    cloudJson<Record<string, Spec>>(event, "/api/templates"),
    cloudJson<{ capabilities: string[] }>(event, "/api/capabilities"),
  ]);
  const have = new Set(agents.agents.map((a) => a.name));
  return {
    agents: agents.agents,
    templates: Object.values(templates).filter((t) => !have.has(t.name)),
    capabilities: caps.capabilities,
  };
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
    return { added: true };
  },
  remove: async (event) => {
    const form = await event.request.formData();
    const name = form.get("name");
    if (typeof name !== "string") return fail(400, { error: "Missing agent." });
    await cloudFetch(event, `/api/agents/${encodeURIComponent(name)}`, { method: "DELETE" });
    return { removed: true };
  },
};
