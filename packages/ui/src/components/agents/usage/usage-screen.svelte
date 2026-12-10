<script lang="ts">
import { ChartIcon, DangerTriangleIcon } from "@solar-icons/svelte/linear";
import {
	StatCard,
	StatCardChart,
	StatCardContent,
	StatCardDescription,
	StatCardHeader,
	StatCardTitle,
	StatCardTrend,
	StatCardValue,
} from "../../blocks/stat-card/index.js";
import { Alert, AlertDescription, AlertTitle } from "../../ui/alert/index.js";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "../../ui/alert-dialog/index.js";
import { Badge } from "../../ui/badge/index.js";
import { Button } from "../../ui/button/index.js";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../../ui/empty/index.js";
import { ToggleGroup, ToggleGroupItem } from "../../ui/toggle-group/index.js";
import { compact, dailySeries, halfTrend, modelLabel, usd } from "./format";
import type { UsageSource, UsageSummary } from "./types";

/**
 * Tokens, money spent and money saved by running models locally, over a period, by model. Shared
 * by the web app and the desktop; `source` says where the totals live.
 */
let { source }: { source: UsageSource } = $props();

const PERIODS = [
	{ value: "7", label: "7 days" },
	{ value: "30", label: "30 days" },
	{ value: "90", label: "90 days" },
];

let period = $state("30");
let summary = $state<UsageSummary | null>(null);
let error = $state<string>();
let loading = $state(true);
let confirmClear = $state(false);
let clearing = $state(false);

async function load(days = Number(period)) {
	loading = true;
	try {
		summary = await source.summary(days);
		error = undefined;
	} catch (e) {
		error = e instanceof Error ? e.message : "Usage could not be loaded.";
	} finally {
		loading = false;
	}
}

$effect(() => {
	void load(Number(period));
});

async function clear() {
	clearing = true;
	try {
		await source.clear();
		confirmClear = false;
		await load();
	} catch (e) {
		error = e instanceof Error ? e.message : "Usage could not be cleared.";
	} finally {
		clearing = false;
	}
}

const series = $derived(summary ? dailySeries(summary) : []);
const status = $derived(loading && !summary ? "loading" : "ready");
const empty = $derived(summary !== null && summary.totals.calls === 0);
const tokens = $derived(summary ? summary.totals.input + summary.totals.output : 0);
const localShare = $derived.by(() => {
	if (!summary || !tokens) return 0;
	const local = summary.models.filter((m) => m.local).reduce((n, m) => n + m.input + m.output, 0);
	return Math.round((local / tokens) * 100);
});
</script>

<div class="flex flex-col gap-5">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<ToggleGroup type="single" variant="segmented" size="sm" label="Period" bind:value={period}>
			{#each PERIODS as p (p.value)}<ToggleGroupItem value={p.value}>{p.label}</ToggleGroupItem>{/each}
		</ToggleGroup>
		<Button size="sm" variant="ghost" disabled={!summary || empty} onclick={() => (confirmClear = true)}>Clear usage</Button>
	</div>

	{#if error}
		<Alert variant="destructive">
			<DangerTriangleIcon size={18} />
			<AlertTitle>Could not load usage</AlertTitle>
			<AlertDescription>
				<p>{error}</p>
				<Button size="sm" variant="secondary" class="mt-2" onclick={() => load()}>Try again</Button>
			</AlertDescription>
		</Alert>
	{:else if empty}
		<Empty class="pt-[6dvh]">
			<EmptyHeader>
				<EmptyMedia variant="icon"><ChartIcon size={20} /></EmptyMedia>
				<EmptyTitle>Nothing used in this period</EmptyTitle>
				<EmptyDescription>Tokens, spending and what local models saved show up here once agents start working.</EmptyDescription>
			</EmptyHeader>
		</Empty>
	{:else}
		<div class="grid gap-4 md:grid-cols-3">
			<StatCard name="Tokens" data={series} dataKey="tokens" value={tokens} label={`${compact(summary?.totals.calls ?? 0)} model calls`} trend={halfTrend(series.map((d) => d.tokens))} comparisonLabel="vs the first half of the period" formatValue={compact} {status} size="sm">
				<StatCardHeader><StatCardTitle>Tokens</StatCardTitle><StatCardTrend /></StatCardHeader>
				<StatCardContent><StatCardValue /><StatCardDescription /><StatCardChart /></StatCardContent>
			</StatCard>
			<StatCard name="Spent" data={series} dataKey="costUsd" value={summary?.totals.costUsd ?? 0} label="At each model's price" trend={halfTrend(series.map((d) => d.costUsd))} positive="down" comparisonLabel="vs the first half of the period" formatValue={usd} {status} size="sm" color="var(--chart-4)">
				<StatCardHeader><StatCardTitle>Spent</StatCardTitle><StatCardTrend /></StatCardHeader>
				<StatCardContent><StatCardValue /><StatCardDescription /><StatCardChart /></StatCardContent>
			</StatCard>
			<StatCard name="Saved by running locally" data={series} dataKey="savedUsd" value={summary?.totals.savedUsd ?? 0} label={summary?.baseline ? `vs ${summary.baseline.name} · ${localShare}% of tokens local` : `${localShare}% of tokens local`} trend={halfTrend(series.map((d) => d.savedUsd))} comparisonLabel="vs the first half of the period" formatValue={usd} {status} size="sm" color="var(--chart-3)">
				<StatCardHeader><StatCardTitle>Saved locally</StatCardTitle><StatCardTrend /></StatCardHeader>
				<StatCardContent><StatCardValue /><StatCardDescription /><StatCardChart /></StatCardContent>
			</StatCard>
		</div>

		{#if summary?.models.length}
			<section class="flex flex-col gap-2" aria-label="By model">
				<h2 class="font-heading text-sm font-medium">By model</h2>
				<ul class="flex flex-col rounded-2xl bg-card p-1">
					{#each summary.models as m (m.model)}
						<li class="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm">
							<span class="min-w-0 flex-1 truncate" title={m.model}>{modelLabel(m.model)}</span>
							<Badge size="sm" variant={m.local ? "secondary" : "outline"}>{m.local ? "On this computer" : "Cloud"}</Badge>
							<span class="w-24 text-end tabular-nums text-muted-foreground">{compact(m.input + m.output)} tokens</span>
							<span class="w-20 text-end tabular-nums">{m.local ? `saved ${usd(m.savedUsd)}` : usd(m.costUsd)}</span>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	{/if}
</div>

<AlertDialog bind:open={confirmClear}>
	<AlertDialogContent>
		<AlertDialogHeader>
			<AlertDialogTitle>Clear all usage?</AlertDialogTitle>
			<AlertDialogDescription>Every token, spending and savings total is deleted. Runs and chats stay. This can’t be undone.</AlertDialogDescription>
		</AlertDialogHeader>
		<AlertDialogFooter>
			<AlertDialogCancel>Keep it</AlertDialogCancel>
			<AlertDialogAction destructive disabled={clearing} onclick={clear}>Clear usage</AlertDialogAction>
		</AlertDialogFooter>
	</AlertDialogContent>
</AlertDialog>
