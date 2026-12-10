import { z } from "zod";
import type { RunEvent } from "../contracts/events";
import { type Effect, judge, type Verdict } from "./permissions";
import type { EventHandler, Hook, HookHandler, Plugin, PluginDef, Tool, ToolContext } from "./plugin";
import type { AgentSpec } from "./spec";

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
export type Decision = Verdict | { kind: "missing"; reason: string; rule: "missing" };

/** A plugin as packages/catalog/harness/plugins.json describes it, for the desktop registry and UIs. */
export interface PluginManifest {
	id: string;
	name: string;
	description: string;
	capabilities: string[];
	tools: string[];
	hooks: Hook[];
	/** Event types it observes; `*` for all. */
	events: string[];
	/** JSON Schema of its per-agent settings, when it has any. */
	settings?: Record<string, unknown>;
}

/** Everything but `settings`, which the gate fills in from the spec for the tool's own plugin. */
export type CallContext = Omit<ToolContext, "settings">;

export interface Harness {
	/** Every registered capability, for the builder to offer. */
	capabilities(): string[];
	/** Only the tools this spec may see. Others are absent, not hidden. */
	toolsFor(spec: AgentSpec): Tool[];
	/** What each capability gives, for the builder prompt. */
	catalog(): { capability: string; description?: string; tools: { name: string; description: string; effect: Effect }[] }[];
	/** Unknown capability names in a spec, so the builder can reject them before saving. */
	unknownCapabilities(spec: AgentSpec): string[];
	/** Problems with `spec.plugins`: unknown plugin ids or settings their schema rejects. */
	settingsIssues(spec: AgentSpec): string[];
	/** Everything that stops a spec from being saved (unknown capabilities, bad plugin settings), as one message. */
	specProblem(spec: AgentSpec): string | null;
	/** The spec's tools as a model sees them: name, description, JSON Schema. */
	toolDefs(spec: AgentSpec): ToolDef[];
	/** The permission verdict for a call; pass `args` to include per-call checks (sites, recipients). */
	decide(spec: AgentSpec, tool: string, args?: unknown): Decision;
	/** The capability a tool belongs to, so a tool name can stand in for its capability. */
	capabilityOf(tool: string): string | undefined;
	/** Runs a call the gate allowed (or a person approved): validates args, then hooks around the tool. */
	execute(spec: AgentSpec, ctx: CallContext, tool: string, args: unknown): Promise<unknown>;
	/** Hands an event to the plugins observing it. Never throws; resolves once they finished. */
	notify(event: RunEvent, ctx: { agent: string; env: Env }): Promise<void>;
	manifests(): PluginManifest[];
}

type Registered = PluginDef & { tools: string[]; capabilities: Set<string>; hooks: Set<Hook>; events: Set<string> };

const asDef = (p: Plugin | PluginDef, i: number): PluginDef => (typeof p === "function" ? { id: `plugin-${i + 1}`, name: `Plugin ${i + 1}`, description: "", setup: p } : p);

/** Decision (architecture): the gate is code on the call path, not a prompt instruction. */
export function createHarness(plugins: readonly (Plugin | PluginDef)[]): Harness {
	const tools = new Map<string, Tool>();
	const owner = new Map<string, Registered>();
	const declared = new Map<string, string>();
	const hooks: Record<Hook, HookHandler[]> = { beforeTool: [], afterTool: [] };
	const observers: { types: Set<string> | "*"; handler: EventHandler }[] = [];
	const registered = new Map<string, Registered>();

	plugins.forEach((p, i) => {
		const def = asDef(p, i);
		if (registered.has(def.id)) throw new Error(`Plugin "${def.id}" is registered twice.`);
		const reg: Registered = { ...def, tools: [], capabilities: new Set(), hooks: new Set(), events: new Set() };
		registered.set(def.id, reg);
		def.setup({
			registerTool(tool) {
				if (tools.has(tool.name)) throw new Error(`Tool "${tool.name}" is registered twice.`);
				tools.set(tool.name, tool as Tool);
				owner.set(tool.name, reg);
				reg.tools.push(tool.name);
				reg.capabilities.add(tool.capability);
			},
			declareCapability(name, description) {
				declared.set(name, description);
				reg.capabilities.add(name);
			},
			on(hook, handler) {
				hooks[hook].push(handler);
				reg.hooks.add(hook);
			},
			onEvent(types, handler) {
				observers.push({ types: types === "*" ? "*" : new Set(types), handler });
				for (const t of types === "*" ? ["*"] : types) reg.events.add(t);
			},
		});
	});

	const toolsFor = (spec: AgentSpec) => [...tools.values()].filter((t) => spec.capabilities.includes(t.capability));
	const settingsOf = (spec: AgentSpec, plugin: Registered | undefined) => (plugin?.settings ? plugin.settings.parse(spec.plugins[plugin.id] ?? {}) : {});

	return {
		capabilities: () => [...new Set([...[...tools.values()].map((t) => t.capability), ...declared.keys()])].sort(),
		toolsFor,
		catalog() {
			return this.capabilities().map((capability) => ({
				capability,
				...(declared.has(capability) ? { description: declared.get(capability) } : {}),
				tools: [...tools.values()]
					.filter((t) => t.capability === capability)
					.map((t) => ({ name: t.name, description: t.description, effect: t.effect })),
			}));
		},
		unknownCapabilities(spec) {
			const known = new Set(this.capabilities());
			return spec.capabilities.filter((c) => !known.has(c));
		},
		settingsIssues(spec) {
			return Object.entries(spec.plugins).flatMap(([id, value]) => {
				const plugin = registered.get(id);
				if (!plugin) return [`Unknown plugin "${id}".`];
				if (!plugin.settings) return [`Plugin "${id}" has no settings.`];
				const parsed = plugin.settings.safeParse(value);
				return parsed.success ? [] : [`Settings for "${id}": ${z.prettifyError(parsed.error)}`];
			});
		},
		specProblem(spec) {
			const unknown = this.unknownCapabilities(spec);
			if (unknown.length) return `Unknown capabilities: ${unknown.join(", ")}`;
			const issues = this.settingsIssues(spec);
			return issues.length ? issues.join(" ") : null;
		},
		toolDefs(spec) {
			return toolsFor(spec).map((t) => ({
				name: t.name,
				description: t.description,
				parameters: z.toJSONSchema(t.parameters) as Record<string, unknown>,
			}));
		},
		capabilityOf: (name) => tools.get(name)?.capability,
		decide(spec, name, args) {
			const tool = tools.get(name);
			if (!tool) return { kind: "missing", rule: "missing", reason: `There is no tool named "${name}".` };
			if (!spec.capabilities.includes(tool.capability)) {
				return { kind: "missing", rule: "missing", reason: new CapabilityError(spec.name, name, tool.capability).message };
			}
			const parsed = args === undefined ? undefined : tool.parameters.safeParse(args);
			const target = parsed?.success ? tool.target?.(parsed.data) : undefined;
			return judge({ level: spec.permission, effect: tool.effect, setting: spec.approval[name], web: spec.web, ...(target ? { target } : {}) });
		},
		async execute(spec, ctx, name, rawArgs) {
			const tool = tools.get(name);
			if (!tool) throw new Error(`Unknown tool "${name}".`);
			if (!spec.capabilities.includes(tool.capability)) throw new CapabilityError(spec.name, name, tool.capability);
			const args = tool.parameters.parse(rawArgs) as z.infer<typeof tool.parameters>;
			const event = { agent: spec.name, tool: name, args };
			for (const h of hooks.beforeTool) await h(event);
			const result = await tool.run({ ...ctx, settings: settingsOf(spec, owner.get(name)) }, args);
			for (const h of hooks.afterTool) await h(event);
			return result;
		},
		async notify(event, ctx) {
			const due = observers.filter((o) => o.types === "*" || o.types.has(event.type));
			// Decision (architecture): observers cannot fail or slow a run's logic; they only see it.
			await Promise.allSettled(
				due.map(async (o) => {
					try {
						await o.handler(event, ctx);
					} catch (e) {
						console.warn(`A plugin's ${event.type} handler failed: ${(e as Error).message}`);
					}
				}),
			);
		},
		manifests() {
			return [...registered.values()].map((p) => ({
				id: p.id,
				name: p.name,
				description: p.description,
				capabilities: [...p.capabilities].sort(),
				tools: p.tools,
				hooks: [...p.hooks],
				events: [...p.events],
				...(p.settings ? { settings: z.toJSONSchema(p.settings) as Record<string, unknown> } : {}),
			}));
		},
	};
}
