import type { UsageSource, UsageSummary } from "@airlock/ui/components/agents/usage/index.js";
import { commands } from "../bindings";

/** Usage on this computer, from the Rust run log, in the same shape as apps/cloud. */
export const desktopUsageSource: UsageSource = {
  async summary(days) {
    const res = await commands.usageSummary(days);
    if (res.status === "error") throw new Error(res.error);
    return JSON.parse(res.data) as UsageSummary;
  },
  async clear() {
    const res = await commands.usageClear();
    if (res.status === "error") throw new Error(res.error);
  },
};
