<script lang="ts">
import RunInspector from "./run-inspector.svelte";
import { flatten } from "./format";
import type { AgentActivity, RunSource } from "./types";

/**
 * One run's page body: loads it from `source`, refreshes every 2 seconds while anything works,
 * and answers approvals. `onNavigate` opens another run (an approved call may continue in one).
 */
let {
	source,
	runId,
	initial = null,
	onNavigate,
	onChange,
}: {
	source: RunSource;
	runId: string;
	initial?: AgentActivity | null;
	onNavigate?: (runId: string) => void;
	/** Tells the page header what is shown, for its summary line. */
	onChange?: (run: AgentActivity | null) => void;
} = $props();

let run = $state<AgentActivity | null>(null);
let error = $state<string>();
let loading = $state(false);

async function refresh() {
	loading = true;
	try {
		run = await source.activity(runId);
		error = undefined;
	} catch (e) {
		error = e instanceof Error ? e.message : "The run could not be loaded. Try again in a moment.";
	} finally {
		loading = false;
	}
}

// A new run id, or fresh data from the page, replaces what is shown.
$effect.pre(() => {
	run = initial;
	if (!initial) void refresh();
});
$effect(() => onChange?.(run));

const live = $derived(run ? flatten(run).some((r) => r.agent.status === "running") : false);
$effect(() => {
	if (!live) return;
	const timer = setInterval(refresh, 2000);
	return () => clearInterval(timer);
});

async function decide(approvalId: string, approve: boolean) {
	try {
		const { next } = await source.decide(approvalId, approve);
		if (next && next !== runId && onNavigate) return onNavigate(next);
		await refresh();
	} catch (e) {
		error = e instanceof Error ? e.message : "Your answer did not reach the agent. Try again.";
		throw e;
	}
}
</script>

<RunInspector {run} {loading} {error} onRetry={refresh} onDecide={decide} />
