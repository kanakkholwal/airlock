import { z } from "zod";
import localRaw from "../generated/chat-models.json";
import raw from "../generated/models.json";

/** `<provider>:<model>`. The model part may itself hold `/` or `:` (`gateway:anthropic/claude-x`). */
export const ModelRef = z.string().regex(/^[a-z0-9-]+:.+$/, "Expected provider:model");
export type ModelRef = z.infer<typeof ModelRef>;

export const Tier = z.enum(["fast", "smart", "cheap"]);
export type Tier = z.infer<typeof Tier>;

export const Cap = z.enum(["tools", "json", "vision", "reasoning"]);
export type Cap = z.infer<typeof Cap>;

const Rating = z.number().int().min(1).max(5);

/**
 * Decision (architecture): one shape for cloud and local models, so one router ranks both. Tiers are
 * what callers ask for, not a label on a model: the router derives them from speed, intelligence and
 * price. `local` marks models that run on the person's computer and how much memory they need.
 */
export const CatalogEntry = z.object({
	ref: ModelRef,
	name: z.string(),
	/** Window the router budgets against; `max_context` is the model's own maximum. */
	context: z.number().int().positive(),
	max_context: z.number().int().positive(),
	max_output: z.number().int().positive(),
	caps: z.array(Cap),
	speed: Rating,
	intelligence: Rating,
	price: z.object({ in_per_mtok: z.number().nonnegative(), out_per_mtok: z.number().nonnegative() }),
	paid_plan: z.boolean(),
	trains_on_data: z.boolean(),
	/** Passed Airlock's evals (`pnpm eval`). Tier picks prefer these; others run when named or as fallbacks. */
	evaluated: z.boolean().default(false),
	local: z.object({ memoryBytes: z.number().nonnegative() }).optional(),
	/** Labels for people, written by packages/catalog/scripts/profile.mjs. */
	profile: z.object({ cost: z.string(), smartness: z.string(), heaviness: z.string() }).optional(),
});
export type CatalogEntry = z.infer<typeof CatalogEntry>;

/** The fields Airlock's local catalog (`chat-models.json`, shared with the desktop app) gives the router. */
export const LocalModel = z.object({
	id: z.string(),
	name: z.string(),
	context: z.number().int().positive(),
	max_context: z.number().int().positive(),
	caps: z.array(Cap),
	tags: z.array(z.string()).default([]),
	speed: Rating.optional(),
	intelligence: Rating.optional(),
	/** Written by packages/catalog/scripts/profile.mjs, which mirrors the desktop's memory estimate. */
	profile: z.object({ cost: z.string(), smartness: z.string(), heaviness: z.string(), memory_bytes: z.number().nonnegative() }),
});
export type LocalModel = z.infer<typeof LocalModel>;

export const LOCAL_MODELS: readonly LocalModel[] = z.object({ items: z.array(LocalModel) }).parse(localRaw).items;

export const Catalog = z.object({ schema: z.literal(1), items: z.array(CatalogEntry) });

/** Parsed once at module load, so a bad catalog fails the deploy, not a chat. */
export const CATALOG: readonly CatalogEntry[] = Catalog.parse(raw).items;

export function splitRef(ref: ModelRef): { provider: string; model: string } {
	const i = ref.indexOf(":");
	return { provider: ref.slice(0, i), model: ref.slice(i + 1) };
}

export interface Usage {
	input: number;
	output: number;
	cachedInput: number;
	reasoning: number;
	costUsd: number;
}

export const ZERO_USAGE: Usage = { input: 0, output: 0, cachedInput: 0, reasoning: 0, costUsd: 0 };

/** Decision (architecture): cost is priced at call time and stored, never recomputed, because prices change. */
export function priced(entry: CatalogEntry, input: number, output: number): number {
	return (input * entry.price.in_per_mtok + output * entry.price.out_per_mtok) / 1_000_000;
}

export function addUsage(a: Usage, b: Usage): Usage {
	return {
		input: a.input + b.input,
		output: a.output + b.output,
		cachedInput: a.cachedInput + b.cachedInput,
		reasoning: a.reasoning + b.reasoning,
		costUsd: a.costUsd + b.costUsd,
	};
}
