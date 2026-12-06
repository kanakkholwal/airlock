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
	/** What each capability gives, for the builder prompt. */
	catalog(): { capability: string; tools: { name: string; description: string; outbound: boolean }[] }[];
	/** Forces `ask` on every outbound tool the spec can reach, unless it is already `deny`. */
	enforceApprovals(spec: AgentSpec): AgentSpec;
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
		catalog() {
			return this.capabilities().map((capability) => ({
				capability,
				tools: [...tools.values()]
					.filter((t) => t.capability === capability)
					.map((t) => ({ name: t.name, description: t.description, outbound: Boolean(t.outbound) })),
			}));
		},
		enforceApprovals(spec) {
			const approval = { ...spec.approval };
			for (const tool of toolsFor(spec)) {
				if (tool.outbound && approval[tool.name] !== "deny") approval[tool.name] = "ask";
			}
			return { ...spec, approval };
		},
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
