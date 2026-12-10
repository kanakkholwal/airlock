import type { AgentActivity, RunSource, RunSummary } from "@airlock/ui/components/agents/run-inspector/index.js";

/** Runs of one agent, read from apps/cloud through the same-origin `/api` proxy. */
export function cloudRunSource(agent: string): RunSource {
  const base = `/api/agents/${encodeURIComponent(agent)}`;
  async function json<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${base}${path}`, init).catch(() => null);
    const body = (await res?.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!res?.ok || !body) throw new Error(body?.error ?? "The connection dropped. Your runs are safe; try again in a moment.");
    return body;
  }
  return {
    list: async () => (await json<{ runs: RunSummary[] }>("/runs")).runs,
    activity: (runId) => json<AgentActivity>(`/runs/${encodeURIComponent(runId)}/activity`),
    // An approved call continues as a new run, which the page then opens.
    async decide(approvalId, approve) {
      const body = await json<{ runId?: string }>(`/approvals/${encodeURIComponent(approvalId)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ approve }),
      });
      return body.runId ? { next: body.runId } : {};
    },
    async clear() {
      await json<{ cleared: number }>("/runs", { method: "DELETE" });
    },
  };
}
