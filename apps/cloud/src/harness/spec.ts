import { z } from "zod";
import { ModelRef, Tier } from "../contracts/model";
import { FinishAction } from "./finish";
import { Level, WebRules } from "./permissions";
import { cronIssue } from "./schedule";

/** Decision (architecture): an agent is data. Chat can create one, but never code. */
export const AgentSpec = z.object({
	name: z.string().min(1).max(60),
	/** One line for lists and templates. Falls back to the instructions when absent. */
	description: z.string().max(160).optional(),
	instructions: z.string().min(1).max(4000),
	capabilities: z.array(z.string()).max(16),
	approval: z.record(z.string(), z.enum(["allow", "ask", "deny"])).default({}),
	/** Cron in UTC. Checked here so the builder and the API refuse the same schedules. */
	schedule: z
		.string()
		.optional()
		.superRefine((cron, ctx) => {
			const issue = cron ? cronIssue(cron) : null;
			if (issue) ctx.addIssue({ code: "custom", message: issue });
		}),
	/** What the agent may do without asking; see harness/permissions.ts. */
	permission: Level.default("basic"),
	/** Sites the agent's web tools may visit or must avoid. */
	web: WebRules,
	/** What happens when a run ends (a webhook, an email to the person). Set by the person only. */
	onFinish: z.array(FinishAction).max(5).default([]),
	/** Per-plugin settings by plugin id; each plugin's own schema checks them (harness.settingsIssues). */
	plugins: z.record(z.string(), z.record(z.string(), z.unknown())).default({}),
	/** A catalog ref pins the model; otherwise the router picks from `tier`. */
	model: ModelRef.optional(),
	tier: Tier.default("smart"),
	maxTurns: z.number().int().min(1).max(20).default(6),
	/** Hard stop per run, enforced by the loop, not the prompt. */
	budgetUsd: z.number().positive().max(5).default(0.05),
	/** Helper agents this agent may start with the `agents` capability. */
	helpers: z
		.object({
			tier: Tier.default("cheap"),
			model: ModelRef.optional(),
			maxParallel: z.number().int().min(1).max(8).default(4),
		})
		.default({ tier: "cheap", maxParallel: 4 }),
});
export type AgentSpec = z.infer<typeof AgentSpec>;
