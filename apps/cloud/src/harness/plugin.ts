import type { z } from "zod";
import type { Card } from "../contracts/events";
import type { MemoryStore } from "../ports";
import type { SubResult, SubTask } from "./helpers";
import type { Effect, Target } from "./permissions";

/** Plugins name their own capabilities, so the set is open: `ai`, `browser`, `memory`, anything. */
export type Capability = string;

export interface ToolContext {
	env: Env;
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

export interface Tool<S extends z.ZodType = z.ZodType, Out = unknown> {
	name: string;
	capability: Capability;
	description: string;
	/** What the tool does to the world; the agent's permission level decides what that allows. */
	effect: Effect;
	parameters: S;
	/** The site or recipient a call reaches, for per-call checks (blocked sites, recipients). */
	target?(args: z.infer<S>): Target;
	run(ctx: ToolContext, args: z.infer<S>): Promise<Out>;
}

export type Hook = "beforeTool" | "afterTool";
export type HookHandler = (event: { agent: string; tool: string; args: unknown }) => void | Promise<void>;

/** What a plugin sees. Modelled on Pi's extension API: a default function that registers things. */
export interface PluginApi {
	registerTool<S extends z.ZodType, Out>(tool: Tool<S, Out>): void;
	/** A capability whose tools arrive at run time (MCP servers), so specs may name it. */
	declareCapability(name: Capability, description: string): void;
	on(hook: Hook, handler: HookHandler): void;
}

export type Plugin = (api: PluginApi) => void;
