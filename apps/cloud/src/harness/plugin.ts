import type { z } from "zod";
import type { Card, RunEvent } from "../contracts/events";
import type { MemoryStore } from "../ports";
import type { SubResult, SubTask } from "./helpers";
import type { Effect, Target } from "./permissions";

/** Plugins name their own capabilities, so the set is open: `ai`, `browser`, `memory`, anything. */
export type Capability = string;

export interface ToolContext<Settings = unknown> {
	env: Env;
	/** This agent's settings for the tool's plugin, parsed with the plugin's schema (defaults filled in). */
	settings: Settings;
	/** The signed-in person this agent belongs to; absent in tests and system runs. */
	ownerId?: string;
	/** The agent's own notes, for the memory tools. */
	memory?: MemoryStore;
	/** One model call on the agent's route, counted in the run's cost and timeline. */
	ask(system: string, user: string): Promise<string>;
	/** Runs helper agents in parallel on the parent's behalf; their cost counts toward the parent's budget. */
	spawn(tasks: SubTask[]): Promise<SubResult[]>;
}

/** A tool result with a card for the inspector; the model is shown only `text`. */
export class Carded {
	constructor(
		readonly text: string,
		readonly card: Card,
	) {}
}

export const carded = (text: string, card: Card) => new Carded(text, card);

export interface Tool<S extends z.ZodType = z.ZodType, Out = unknown, Settings = unknown> {
	name: string;
	capability: Capability;
	description: string;
	/** What the tool does to the world; the agent's permission level decides what that allows. */
	effect: Effect;
	parameters: S;
	/** The site or recipient a call reaches, for per-call checks (blocked sites, recipients). */
	target?(args: z.infer<S>): Target;
	run(ctx: ToolContext<Settings>, args: z.infer<S>): Promise<Out>;
}

export type Hook = "beforeTool" | "afterTool";
/** `beforeTool` may throw to stop the call; the error becomes the tool's result. */
export type HookHandler = (event: { agent: string; tool: string; args: unknown }) => void | Promise<void>;

/** Observes the run (any type in packages/catalog/harness/events.json). Cannot change it; errors are logged. */
export type EventHandler = (event: RunEvent, ctx: { agent: string; env: Env }) => void | Promise<void>;

/** What a plugin sees. Modelled on Pi's extension API: a setup function that registers things. */
export interface PluginApi<Settings = unknown> {
	registerTool<S extends z.ZodType, Out>(tool: Tool<S, Out, Settings>): void;
	/** A capability whose tools arrive at run time (MCP servers), so specs may name it. */
	declareCapability(name: Capability, description: string): void;
	on(hook: Hook, handler: HookHandler): void;
	onEvent(types: readonly RunEvent["type"][] | "*", handler: EventHandler): void;
}

/**
 * A built-in plugin. Its manifest (packages/catalog/harness/plugins.json) is written from this, so the
 * desktop registry knows the same ids, tools and settings. `settings` must accept `{}`.
 */
export interface PluginDef<S extends z.ZodType = z.ZodType> {
	id: string;
	name: string;
	description: string;
	/** Per-agent settings under `spec.plugins[id]`. */
	settings?: S;
	setup(api: PluginApi<z.infer<S>>): void;
}

export const definePlugin = <S extends z.ZodType = z.ZodObject<{}>>(def: PluginDef<S>) => def;

/** A bare setup function: fine for tests and small extensions; it has no id, manifest or settings. */
export type Plugin = (api: PluginApi) => void;
