import { z } from "zod";
import { Tier } from "../contracts/model";
import type { Harness } from "./harness";
import { isCapped } from "./permissions";
import { AgentSpec } from "./spec";

export const SubTask = z.object({
	task: z.string().min(1).max(2000),
	tier: Tier.optional(),
	capabilities: z.array(z.string()).max(16).optional(),
});
export type SubTask = z.infer<typeof SubTask>;

export interface SubResult {
	task: string;
	runId: string;
	status: string;
	model: string;
	output: string;
}

/** Capability a spec needs to start helpers. Helpers never get it, so delegation is one level deep. */
export const DELEGATE_CAPABILITY = "agents";

/**
 * Decision (architecture): a helper gets at most its parent's capabilities, never `agents`, and
 * never more than `auto`. Anything the parent would have to ask about is denied: helpers run
 * unattended in parallel, so only the parent may ask for approval.
 */
export function helperSpec(parent: AgentSpec, gate: Harness, task: SubTask, budgetUsd: number): AgentSpec {
	// Models pass tool names here ("web_search"); map them, and inherit the parent's rights if nothing valid is left.
	const allowed = (c: string) => parent.capabilities.includes(c) && c !== DELEGATE_CAPABILITY;
	const asked = [...new Set((task.capabilities ?? []).map((c) => gate.capabilityOf(c) ?? c))].filter(allowed);
	const capabilities = asked.length ? asked : parent.capabilities.filter(allowed);
	const draft = { ...parent, capabilities };
	const approval: Record<string, "allow" | "ask" | "deny"> = {};
	for (const tool of gate.toolsFor(draft)) {
		approval[tool.name] = isCapped(tool.effect) || gate.decide(parent, tool.name).kind !== "allow" ? "deny" : "allow";
	}
	return AgentSpec.parse({
		name: `${parent.name.slice(0, 52)}.helper`,
		instructions: [
			`You are a helper for the "${parent.name}" agent. Do the one task you are given and reply with only the result.`,
			"You cannot send anything or ask the person questions. If the task cannot be done, say why in one line.",
		].join("\n"),
		capabilities,
		approval,
		permission: parent.permission === "read-only" ? "read-only" : "auto",
		web: parent.web,
		model: parent.helpers.model,
		tier: task.tier ?? parent.helpers.tier,
		maxTurns: 4,
		budgetUsd: Math.max(budgetUsd, 0.0001),
	});
}
