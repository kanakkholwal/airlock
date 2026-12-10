import { z } from "zod";
import { Check } from "./checks.ts";

/** One case of packages/catalog/harness/evals.json, shared with the desktop harness. */
export const EvalCase = z.object({
	id: z.string().min(1),
	/** Fields of the agent spec (name and model are filled in by the runner). */
	spec: z.record(z.string(), z.unknown()),
	prompt: z.string().min(1),
	/** Answer a pending approval, then score the continued run. */
	then: z.enum(["approve", "reject"]).optional(),
	/** MCP servers to connect to the agent before the prompt. */
	mcp: z.array(z.object({ name: z.string(), url: z.url() })).optional(),
	checks: z.array(Check).min(1),
});
export type EvalCase = z.infer<typeof EvalCase>;

/** Validates the shared file; a bad case fails here, before any model is called. */
export function parseCases(raw: unknown): EvalCase[] {
	const cases = z.object({ cases: z.array(EvalCase) }).parse(raw).cases;
	const ids = cases.map((c) => c.id);
	const dup = ids.find((id, i) => ids.indexOf(id) !== i);
	if (dup) throw new Error(`Duplicate eval case id: ${dup}`);
	return cases;
}
