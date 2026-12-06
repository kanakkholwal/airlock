import type { z } from "zod";
import type { AgentSpec } from "./spec";
import type { Hook, HookHandler, Plugin, Tool } from "./plugin";

export class CapabilityError extends Error {
	constructor(agent: string, tool: string, capability: string) {
		super(`Agent "${agent}" has no "${capability}" capability, so it cannot use "${tool}".`);
		this.name = "CapabilityError";
	}
}

export type Outcome =
	| { status: "done"; result: unknown }
	| { status: "needs_approval"; tool: string; args: unknown }
	| { status: "denied"; tool: string };

export interface Harness {
	/** Every registered capability, for the builder to offer. */
	capabilities(): string[];
	/** Only the tools this spec may see. Others are absent, not hidden. */
	toolsFor(spec: AgentSpec): Tool[];
	/** Unknown capability names in a spec, so the builder can reject them before saving. */
	unknownCapabilities(spec: AgentSpec): string[];
	run(spec: AgentSpec, env: Env, tool: string, args: unknown): Promise<Outcome>;
}

/** Decision (architecture): the gate is code on the call path, not a prompt instruction. */
export function createHarness(plugins: readonly Plugin[]): Harness {
	const tools = new Map<string, Tool>();
	const hooks: Record<Hook, HookHandler[]> = { beforeTool: [], afterTool: [] };

	for (const plugin of plugins) {
		plugin({
			registerTool(tool) {
				if (tools.has(tool.name)) throw new Error(`Tool "${tool.name}" is registered twice.`);
				tools.set(tool.name, tool as Tool);
			},
			on(hook, handler) {
				hooks[hook].push(handler);
			},
		});
	}

	const toolsFor = (spec: AgentSpec) => [...tools.values()].filter((t) => spec.capabilities.includes(t.capability));

	return {
		capabilities: () => [...new Set([...tools.values()].map((t) => t.capability))].sort(),
		toolsFor,
		unknownCapabilities(spec) {
			const known = new Set([...tools.values()].map((t) => t.capability));
			return spec.capabilities.filter((c) => !known.has(c));
		},
		async run(spec, env, name, rawArgs) {
			const tool = tools.get(name);
			if (!tool) throw new Error(`Unknown tool "${name}".`);
			if (!spec.capabilities.includes(tool.capability)) throw new CapabilityError(spec.name, name, tool.capability);
			const approval = spec.approval[name] ?? "allow";
			if (approval === "deny") return { status: "denied", tool: name };
			if (approval === "ask") return { status: "needs_approval", tool: name, args: rawArgs };
			const args = tool.parameters.parse(rawArgs) as z.infer<typeof tool.parameters>;
			const event = { agent: spec.name, tool: name, args };
			for (const h of hooks.beforeTool) await h(event);
			const result = await tool.run({ env }, args);
			for (const h of hooks.afterTool) await h(event);
			return { status: "done", result };
		},
	};
}
