import type { DiffLine } from "../../ui/file-diff/index.js";
import type { AgentStatus } from "../agent-list/index.js";
import type { AgentActivity, RunStatus, Step } from "./types";

/** The run's statuses onto the five Agent List markers. */
export function agentStatus(status: RunStatus): AgentStatus {
	if (status === "running") return "running";
	if (status === "waiting") return "needs-input";
	if (status === "done" || status === "skipped") return "done";
	return "failed";
}

const STATUS_WORD: Record<RunStatus, string> = {
	running: "Working",
	done: "Done",
	waiting: "Waiting for you",
	failed: "Failed",
	budget: "Stopped at its budget",
	turns: "Stopped at its step limit",
	cancelled: "Cancelled",
	skipped: "Skipped",
};

export const statusWord = (status: RunStatus) => STATUS_WORD[status];

export const host = (url: string) => {
	try {
		return new URL(url).hostname.replace(/^www\./, "");
	} catch {
		return url;
	}
};

/** One line saying what the step did, in the person's words. */
export function stepTitle(step: Step): string {
	const target = step.target ?? "";
	switch (step.kind) {
		case "searched":
			return target ? `Searched for “${target}”` : "Searched the web";
		case "read":
			return target ? `Read ${host(target)}` : "Read a page";
		case "opened":
			return target ? `Opened ${target}` : "Opened a file";
		case "changed":
			return target ? `Changed ${target}` : `Used ${step.tool}`;
		case "sent":
			return target ? `Sent to ${target}` : "Sent a message";
		case "delegated":
			return "Handed tasks to helpers";
		case "asked":
			return `Asked you before ${step.tool}`;
		case "blocked":
			return `Not allowed: ${step.tool}`;
		default:
			return target ? `${step.tool}: ${target}` : `Used ${step.tool}`;
	}
}

export function duration(ms: number | undefined): string {
	if (ms === undefined) return "";
	if (ms < 1000) return `${Math.round(ms)}ms`;
	const s = ms / 1000;
	return s < 60 ? `${s.toFixed(s < 10 ? 1 : 0)}s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}

export function runSeconds(agent: AgentActivity, now = Date.now()): number | undefined {
	if (!agent.startedAt) return undefined;
	const end = agent.endedAt ? Date.parse(agent.endedAt) : now;
	return Math.max(0, (end - Date.parse(agent.startedAt)) / 1000);
}

export const tokens = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k tokens` : `${n} tokens`);

export const cost = (usd: number | undefined) => (usd === undefined ? "" : usd === 0 ? "free" : usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(2)}`);

/** Model, time, tokens and cost on one line. */
export function agentMeta(agent: AgentActivity, now?: number): string {
	const seconds = runSeconds(agent, now);
	const model = agent.model?.split("/").pop()?.split(":").pop();
	return [model, seconds === undefined ? "" : duration(seconds * 1000), agent.stats.tokens ? tokens(agent.stats.tokens) : "", cost(agent.usage?.costUsd)]
		.filter(Boolean)
		.join(" · ");
}

/** A unified diff patch as File Diff lines; hunk headers are left out. */
export function diffLines(patch: string): DiffLine[] {
	return patch
		.split("\n")
		.filter((l) => !l.startsWith("@@") && !l.startsWith("---") && !l.startsWith("+++"))
		.map((l) => ({ kind: l.startsWith("+") ? "add" : l.startsWith("-") ? "remove" : "context", text: l.slice(1) }));
}

/** Pretty JSON when the arguments parse, the raw text otherwise. */
export function prettyArgs(args: string): string {
	try {
		return JSON.stringify(JSON.parse(args), null, 2);
	} catch {
		return args;
	}
}

/** The run and every helper under it, in order, each with its depth. */
export function flatten(root: AgentActivity, depth = 0): { agent: AgentActivity; depth: number }[] {
	return [{ agent: root, depth }, ...root.helpers.flatMap((h) => flatten(h, depth + 1))];
}
