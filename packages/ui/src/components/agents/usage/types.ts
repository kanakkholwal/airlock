// The usage summary from apps/cloud `GET /api/usage` and the desktop `usage_summary` command;
// both read the rules in packages/catalog/harness/usage.json.

export interface UsageTotals {
	calls: number;
	input: number;
	output: number;
	costUsd: number;
	savedUsd: number;
}

export interface UsageSummary {
	since: string;
	totals: UsageTotals;
	days: (UsageTotals & { day: string })[];
	models: (UsageTotals & { model: string; local: boolean })[];
	agents: (UsageTotals & { agent: string })[];
	/** The cloud model local tokens are priced against. */
	baseline: { ref: string; name: string } | null;
}

/** Where the Usage screen reads totals and clears them: the cloud API or the desktop backend. */
export interface UsageSource {
	summary(days: number): Promise<UsageSummary>;
	/** Deletes every usage total. Runs and chats stay. */
	clear(): Promise<void>;
}
