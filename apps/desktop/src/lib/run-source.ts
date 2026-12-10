import type { AgentActivity, RunSource, RunSummary } from "@airlock/ui/components/agents/run-inspector/index.js";
import { commands } from "../bindings";

/**
 * The assistant's runs from the Rust run log. The commands return JSON in the same shapes as
 * apps/cloud, so the shared screens draw both alike.
 */
export const desktopRunSource: RunSource = {
  async list() {
    const res = await commands.runsList();
    if (res.status === "error") throw new Error(res.error);
    return JSON.parse(res.data) as RunSummary[];
  },
  async activity(runId) {
    const res = await commands.runActivity(runId);
    if (res.status === "error") throw new Error(res.error);
    return JSON.parse(res.data) as AgentActivity;
  },
  // The desktop answers by call id (its approval id), and the run goes on in place.
  async decide(approvalId, approve) {
    await commands.agentDecide(approvalId, approve ? "once" : "deny");
    return {};
  },
  async clear() {
    const res = await commands.runsClear();
    if (res.status === "error") throw new Error(res.error);
  },
};
