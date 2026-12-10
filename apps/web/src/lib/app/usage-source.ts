import type { UsageSource, UsageSummary } from "@airlock/ui/components/agents/usage/index.js";

/** The person's usage across all their agents, from apps/cloud through the `/api` proxy. */
export const cloudUsageSource: UsageSource = {
  async summary(days) {
    const res = await fetch(`/api/usage?days=${days}`).catch(() => null);
    if (!res?.ok) throw new Error("Usage could not be loaded. Try again in a moment.");
    return (await res.json()) as UsageSummary;
  },
  async clear() {
    const res = await fetch("/api/usage", { method: "DELETE" }).catch(() => null);
    if (!res?.ok) throw new Error("Usage could not be cleared. Try again in a moment.");
  },
};
