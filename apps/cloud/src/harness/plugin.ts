import type { z } from "zod";

/** Plugins name their own capabilities, so the set is open: `ai`, `browser`, `memory`, anything. */
export type Capability = string;

export interface ToolContext {
	env: Env;
}

export interface Tool<S extends z.ZodType = z.ZodType, Out = unknown> {
	name: string;
	capability: Capability;
	description: string;
	/** Anything that leaves the system (a message, an email). The builder always makes it `ask`. */
	outbound?: boolean;
	parameters: S;
	run(ctx: ToolContext, args: z.infer<S>): Promise<Out>;
}

export type Hook = "beforeTool" | "afterTool";
export type HookHandler = (event: { agent: string; tool: string; args: unknown }) => void | Promise<void>;

/** What a plugin sees. Modelled on Pi's extension API: a default function that registers things. */
export interface PluginApi {
	registerTool<S extends z.ZodType, Out>(tool: Tool<S, Out>): void;
	on(hook: Hook, handler: HookHandler): void;
}

export type Plugin = (api: PluginApi) => void;
