import type { LanguageModelV4 } from "@ai-sdk/provider";
import { extractReasoningMiddleware, wrapLanguageModel } from "ai";
import { type Cap, type CatalogEntry, type Tier, splitRef } from "../contracts/model";
import { type FallbackHooks, withFallback } from "./fallback";
import { toolSalvageMiddleware } from "./salvage";

/** What the harness needs from the model layer. Adapters build models; nobody else names one. */
export interface ModelHub {
	catalog: readonly CatalogEntry[];
	has(provider: string): boolean;
	/** `affinity` keeps one thread on one replica, so Workers AI can reuse its prompt cache. */
	build(entry: CatalogEntry, call: { metadata: Record<string, string>; affinity?: string }): LanguageModelV4;
}

export interface Want {
	ref?: string;
	tier?: Tier;
	needs?: Cap[];
}

export interface Route {
	primary: CatalogEntry;
	fallbacks: CatalogEntry[];
}

export class RouteError extends Error {
	name = "RouteError";
}

const cost = (e: CatalogEntry) => e.price.in_per_mtok + e.price.out_per_mtok;

/**
 * Decision (architecture): a tier is a ranking, not a label, so cloud and local models compete on one
 * scale. Local models cost 0, so `cheap` prefers them; ties fall to intelligence, then speed.
 */
const RANK: Record<Tier, (a: CatalogEntry, b: CatalogEntry) => number> = {
	smart: (a, b) => b.intelligence - a.intelligence || cost(a) - cost(b) || b.speed - a.speed,
	fast: (a, b) => b.speed - a.speed || b.intelligence - a.intelligence || cost(a) - cost(b),
	cheap: (a, b) => cost(a) - cost(b) || b.intelligence - a.intelligence || b.speed - a.speed,
};

/** A model the person chose to run themselves is trusted like one that passed the evals. */
const trusted = (e: CatalogEntry) => e.evaluated || e.local !== undefined;

/** Explicit ref first, else the best trusted model for the tier. Fallbacks: everything else that fits, in order. */
export function resolve(hub: ModelHub, want: Want): Route {
	const needs = want.needs ?? [];
	const fits = hub.catalog
		.filter((e) => hub.has(splitRef(e.ref).provider) && needs.every((n) => e.caps.includes(n)))
		.sort(RANK[want.tier ?? "smart"]);
	const primary = want.ref ? fits.find((e) => e.ref === want.ref) : (fits.find(trusted) ?? fits[0]);
	if (!primary) {
		const what = needs.join(", ") || "chat";
		throw new RouteError(want.ref ? `Model "${want.ref}" is not available here or cannot do: ${what}.` : `No model available that can do: ${what}.`);
	}
	return { primary, fallbacks: fits.filter((e) => e !== primary) };
}

/** One AI SDK model that tries the route in order. Its responses carry the catalog ref of the leg that answered. */
export function routeModel(hub: ModelHub, route: Route, call: { metadata: Record<string, string>; affinity?: string }, hooks: FallbackHooks = {}): LanguageModelV4 {
	const legs = [route.primary, ...route.fallbacks].map((entry) => ({ ref: entry.ref, model: hub.build(entry, call) }));
	// Outermost first: reasoning is split off before the tool-call scan, so `<think>` notes never reach it.
	return wrapLanguageModel({
		model: withFallback(legs, hooks),
		middleware: [toolSalvageMiddleware, extractReasoningMiddleware({ tagName: "think" })],
	});
}

export function entryFor(hub: ModelHub, ref: string | undefined): CatalogEntry | undefined {
	return hub.catalog.find((e) => e.ref === ref);
}
