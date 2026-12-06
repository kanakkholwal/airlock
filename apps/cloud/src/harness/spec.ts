import { z } from "zod";

/** Decision (architecture): an agent is data. Chat can create one, but never code. */
export const AgentSpec = z.object({
	name: z.string().min(1).max(60),
	/** One line for lists and templates. Falls back to the instructions when absent. */
	description: z.string().max(160).optional(),
	instructions: z.string().min(1).max(4000),
	capabilities: z.array(z.string()).max(16),
	approval: z.record(z.string(), z.enum(["allow", "ask", "deny"])).default({}),
	schedule: z.string().optional(),
});
export type AgentSpec = z.infer<typeof AgentSpec>;
