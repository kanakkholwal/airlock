import { z } from "zod";
import shared from "../generated/permissions.json";

/** How much an agent may do without asking. Chosen per agent by the person. */
export const Level = z.enum(["read-only", "basic", "auto", "full"]);
export type Level = z.infer<typeof Level>;

/** What a tool does to the world. Every tool declares one; the level decides what each means. */
export const Effect = z.enum(["read", "web", "spend", "write", "outbound", "private"]);
export type Effect = z.infer<typeof Effect>;

export const Kind = z.enum(["allow", "ask", "deny"]);
export type Kind = z.infer<typeof Kind>;

/**
 * Decision (product, user 2026-12-10): levels like a coding agent's permission modes. read-only never
 * spends, changes or sends; basic asks before writing or sending; auto asks only before sending; full
 * asks for nothing. The matrix lives in packages/catalog/harness/permissions.json, shared with Rust.
 */
const MATRIX = z.record(Level, z.record(Effect, Kind)).parse(shared.matrix) as Record<Level, Record<Effect, Kind>>;

const CAPPED = new Set(z.array(Effect).parse(shared.capped.effects));

/**
 * Decision (product, user 2026-12-10): sending and private reads stay with the person. No setting
 * loosens them, and helpers (which cannot ask) never run them.
 */
export const isCapped = (effect: Effect) => CAPPED.has(effect);

export const WebRules = z
	.object({
		/** When set, other sites need the person's approval. Subdomains match. */
		allow: z.array(z.string().min(1).max(253)).max(100).default([]),
		/** Never visited, at any level. */
		block: z.array(z.string().min(1).max(253)).max(100).default([]),
	})
	.default({ allow: [], block: [] });
export type WebRules = z.infer<typeof WebRules>;

/** What a call touches, for checks that depend on its arguments. */
export interface Target {
	url?: string;
	recipient?: string;
	/** Not judged; shown in the run log as what the call touched. */
	query?: string;
	path?: string;
}

export interface Verdict {
	kind: Kind;
	/** Which rule decided, for the audit log: `level:basic`, `tool-setting`, `web.block`, ... */
	rule: string;
	reason: string;
	/** The site or recipient the call reaches, when it has one. */
	target?: string;
}

const RANK: Record<Kind, number> = { allow: 0, ask: 1, deny: 2 };
const tighten = (now: Verdict, next: Verdict) => (RANK[next.kind] > RANK[now.kind] ? next : now);

const REASON: Record<Kind, (level: Level, effect: Effect) => string> = {
	allow: (level, effect) => `At "${level}", ${effect} tools run without asking.`,
	ask: (level, effect) => `At "${level}", ${effect} tools need your approval.`,
	deny: (level, effect) => `At "${level}", ${effect} tools are not allowed.`,
};

function hostOf(url: string): string | undefined {
	try {
		return new URL(url).hostname.toLowerCase();
	} catch {
		return undefined;
	}
}

const onList = (host: string, list: readonly string[]) => list.some((d) => host === d.toLowerCase() || host.endsWith(`.${d.toLowerCase()}`));

export interface PolicyInput {
	level: Level;
	effect: Effect;
	/** The agent's per-tool setting, if any. */
	setting?: Kind;
	web: WebRules;
	target?: Target;
}

/**
 * The one place a tool call is judged before it runs. Per-tool settings may tighten anything and
 * loosen anything but sending: only the `full` level lets an outbound tool run unasked, so a spec
 * written by the builder or the API cannot quietly allow sends. Argument checks only tighten.
 */
export function judge(input: PolicyInput): Verdict {
	const { level, effect, setting } = input;
	const base = MATRIX[level][effect];
	let verdict: Verdict = { kind: base, rule: `level:${level}`, reason: REASON[base](level, effect) };
	if (setting && setting !== base) {
		const loosens = RANK[setting] < RANK[base];
		const capped = base === "deny" || isCapped(effect);
		if (!loosens || !capped) verdict = { kind: setting, rule: "tool-setting", reason: `This agent's setting for the tool is "${setting}".` };
	}
	const host = input.target?.url ? hostOf(input.target.url) : undefined;
	if (host && onList(host, input.web.block)) {
		verdict = tighten(verdict, { kind: "deny", rule: "web.block", reason: `${host} is blocked for this agent.` });
	} else if (host && input.web.allow.length && !onList(host, input.web.allow)) {
		verdict = tighten(verdict, { kind: "ask", rule: "web.allow", reason: `${host} is not on this agent's list of sites.` });
	}
	const target = host ?? input.target?.recipient;
	return target ? { ...verdict, target } : verdict;
}

/** MCP's tool hints, as servers send them. All optional and only advisory. */
export interface ToolHints {
	readOnlyHint?: boolean;
	destructiveHint?: boolean;
	openWorldHint?: boolean;
}

/**
 * Decision (product): an MCP tool's effect comes from its server's hints. Read-only stays `read`
 * (`web` when it reaches the open world); one that says it stays inside its own system is `write`;
 * anything else, including no hints at all, is treated as sending something out.
 */
export function effectFromHints(hints: ToolHints | undefined): Effect {
	if (hints?.readOnlyHint) return hints.openWorldHint ? "web" : "read";
	if (hints?.openWorldHint === false) return "write";
	return "outbound";
}
