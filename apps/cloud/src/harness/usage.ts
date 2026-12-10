import type { RunEvent } from "../contracts/events";
import { type CatalogEntry, priced, type Usage } from "../contracts/model";
import shared from "../generated/usage.json";

/** One day's totals for one agent on one model; the unit both the ledger and telemetry use. */
export interface UsageRow {
	day: string;
	agent: string;
	model: string;
	local: boolean;
	calls: number;
	input: number;
	output: number;
	cachedInput: number;
	reasoning: number;
	costUsd: number;
	savedUsd: number;
}

export const SAVINGS_BASELINE = shared.savings.baseline;

/** What tokens a local model handled would have cost on the baseline cloud model (usage.json). */
export function savedUsd(local: boolean, input: number, output: number, baseline: CatalogEntry | undefined): number {
	return local && baseline ? priced(baseline, input, output) : 0;
}

/**
 * Totals one run's model calls (`model.end`, helpers and tool-made calls included) by day, agent and
 * model. Cost was priced when each call ended; only the saving is computed here.
 */
export class UsageTally {
	private readonly rows = new Map<string, UsageRow>();

	constructor(
		private readonly lookup: (ref: string) => CatalogEntry | undefined,
		private readonly baseline: CatalogEntry | undefined,
	) {}

	add(event: RunEvent, agent: string, at: string): void {
		if (event.type !== "model.end") return;
		const day = at.slice(0, 10);
		const local = this.lookup(event.model)?.local !== undefined;
		const key = `${day}|${agent}|${event.model}`;
		const row = this.rows.get(key) ?? { day, agent, model: event.model, local, calls: 0, input: 0, output: 0, cachedInput: 0, reasoning: 0, costUsd: 0, savedUsd: 0 };
		const u: Usage = event.usage;
		row.calls += 1;
		row.input += u.input;
		row.output += u.output;
		row.cachedInput += u.cachedInput;
		row.reasoning += u.reasoning;
		row.costUsd += u.costUsd;
		row.savedUsd += savedUsd(local, u.input, u.output, this.baseline);
		this.rows.set(key, row);
	}

	/** The totals so far, and a fresh start, so a flush never counts a call twice. */
	drain(): UsageRow[] {
		const out = [...this.rows.values()];
		this.rows.clear();
		return out;
	}
}
