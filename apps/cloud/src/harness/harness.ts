import { z } from "zod";
import type { AgentSpec } from "./spec";
import type { Hook, HookHandler, Plugin, Tool, ToolContext } from "./plugin";

export class CapabilityError extends Error {
	constructor(agent: string, tool: string, capability: string) {
		super(`Agent "${agent}" has no "${capability}" capability, so it cannot use "${tool}".`);
		this.name = "CapabilityError";
	}
}

/** A tool as a model sees it: name, description, JSON Schema of the arguments. */
export interface ToolDef {
	name: string;
	description: string;
	parameters: Record<string, unknown>;
}

/** What the gate says about one call, before anything runs. */
export type Decision = { kind: "allow" | "ask" | "deny" } | { kind: "missing"; reason: string };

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
	/** The spec's tools as a model sees them: name, description, JSON Schema. */
	toolDefs(spec: AgentSpec): ToolDef[];
	decide(spec: AgentSpec, tool: string): Decision;
	/** The capability a tool belongs to, so a tool name can stand in for its capability. */
	capabilityOf(tool: string): string | undefined;
	/** Runs a call the gate allowed (or a person approved): validates args, then hooks around the tool. */
	execute(spec: AgentSpec, ctx: ToolContext, tool: string, args: unknown): Promise<unknown>;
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
		toolDefs(spec) {
			return toolsFor(spec).map((t) => ({
				name: t.name,
				description: t.description,
				parameters: z.toJSONSchema(t.parameters) as Record<string, unknown>,
			}));
		},
		capabilityOf: (name) => tools.get(name)?.capability,
		decide(spec, name) {
			const tool = tools.get(name);
			if (!tool) return { kind: "missing", reason: `There is no tool named "${name}".` };
			if (!spec.capabilities.includes(tool.capability)) return { kind: "missing", reason: new CapabilityError(spec.name, name, tool.capability).message };
			const own = spec.approval[name] ?? "allow";
			// Decision (product): enforced here, not only by the builder, so a spec from any source asks first.
			return { kind: tool.outbound && own !== "deny" ? "ask" : own };
		},
		async execute(spec, ctx, name, rawArgs) {
			const tool = tools.get(name);
			if (!tool) throw new Error(`Unknown tool "${name}".`);
			if (!spec.capabilities.includes(tool.capability)) throw new CapabilityError(spec.name, name, tool.capability);
			const args = tool.parameters.parse(rawArgs) as z.infer<typeof tool.parameters>;
			const event = { agent: spec.name, tool: name, args };
			for (const h of hooks.beforeTool) await h(event);
			const result = await tool.run(ctx, args);
			for (const h of hooks.afterTool) await h(event);
			return result;
		},
	};
}
