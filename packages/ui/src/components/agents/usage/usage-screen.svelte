<script lang="ts">
import IconChartBar from "@tabler/icons-svelte-runes/icons/chart-bar";
import IconAlertTriangle from "@tabler/icons-svelte-runes/icons/alert-triangle";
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
import { GithubCalendar } from "../../blocks/github-calendar/index.js";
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
const localTokens = $derived(summary ? summary.models.filter((m) => m.local).reduce((n, m) => n + m.input + m.output, 0) : 0);
const cloudTokens = $derived(summary ? summary.models.filter((m) => !m.local).reduce((n, m) => n + m.input + m.output, 0) : 0);
const localShare = $derived(tokens ? Math.round((localTokens / tokens) * 100) : 0);
// Bars are relative to the busiest row, so the biggest model or agent always fills the track.
const maxModel = $derived(summary ? Math.max(1, ...summary.models.map((m) => m.input + m.output)) : 1);
const agents = $derived(summary ? [...summary.agents].sort((a, b) => b.input + b.output - (a.input + a.output)) : []);
const maxAgent = $derived(Math.max(1, ...agents.map((a) => a.input + a.output)));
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
			<IconAlertTriangle size={18} />
			<AlertTitle>Could not load usage</AlertTitle>
			<AlertDescription>
				<p>{error}</p>
				<Button size="sm" variant="secondary" class="mt-2" onclick={() => load()}>Try again</Button>
			</AlertDescription>
		</Alert>
	{:else if empty}
		<Empty class="pt-[6dvh]">
			<EmptyHeader>
				<EmptyMedia variant="icon"><IconChartBar size={20} /></EmptyMedia>
				<EmptyTitle>Nothing used in this period</EmptyTitle>
				<EmptyDescription>Tokens, spending and what local models saved show up here once agents start working.</EmptyDescription>
			</EmptyHeader>
		</Empty>
	{:else}
		<div class="grid gap-4 md:grid-cols-3">
			<StatCard name="Tokens" data={series} dataKey="tokens" value={tokens} label={`${compact(summary?.totals.calls ?? 0)} model calls`} trend={halfTrend(series.map((d) => d.tokens))} comparisonLabel="vs the first half of the period" formatValue={compact} {status} size="sm" class="bg-muted shadow-none">
				<StatCardHeader><StatCardTitle>Tokens</StatCardTitle><StatCardTrend /></StatCardHeader>
				<StatCardContent><StatCardValue /><StatCardDescription /><StatCardChart /></StatCardContent>
			</StatCard>
			<StatCard name="Spent" data={series} dataKey="costUsd" value={summary?.totals.costUsd ?? 0} label="At each model's price" trend={halfTrend(series.map((d) => d.costUsd))} positive="down" comparisonLabel="vs the first half of the period" formatValue={usd} {status} size="sm" color="var(--chart-4)" class="bg-muted shadow-none">
				<StatCardHeader><StatCardTitle>Spent</StatCardTitle><StatCardTrend /></StatCardHeader>
				<StatCardContent><StatCardValue /><StatCardDescription /><StatCardChart /></StatCardContent>
			</StatCard>
			<StatCard name="Saved by running locally" data={series} dataKey="savedUsd" value={summary?.totals.savedUsd ?? 0} label={summary?.baseline ? `vs ${summary.baseline.name} · ${localShare}% of tokens local` : `${localShare}% of tokens local`} trend={halfTrend(series.map((d) => d.savedUsd))} comparisonLabel="vs the first half of the period" formatValue={usd} {status} size="sm" color="var(--chart-3)" class="bg-muted shadow-none">
				<StatCardHeader><StatCardTitle>Saved locally</StatCardTitle><StatCardTrend /></StatCardHeader>
				<StatCardContent><StatCardValue /><StatCardDescription /><StatCardChart /></StatCardContent>
			</StatCard>
		</div>

		<section class="flex flex-col gap-3" aria-label="Where it ran">
			<h2 class="font-heading text-sm font-medium">Where it ran</h2>
			<div class="flex flex-col gap-3 rounded-2xl bg-muted p-4">
				<div class="flex h-2.5 w-full overflow-hidden rounded-full bg-foreground/[0.08]" role="img" aria-label={`${localShare}% on this computer, ${100 - localShare}% in the cloud`}>
					<span class="h-full bg-(--chart-3)" style:width="{localShare}%"></span>
					<span class="h-full bg-(--chart-4)" style:width="{tokens ? 100 - localShare : 0}%"></span>
				</div>
				<div class="grid gap-3 sm:grid-cols-2">
					<div class="flex items-start gap-2">
						<span class="mt-1.5 size-2 shrink-0 rounded-full bg-(--chart-3)"></span>
						<div class="text-sm">
							<p class="font-medium tabular-nums">{localShare}% on this computer</p>
							<p class="text-xs text-muted-foreground tabular-nums">{compact(localTokens)} tokens, saved {usd(summary?.totals.savedUsd ?? 0)}</p>
						</div>
					</div>
					<div class="flex items-start gap-2">
						<span class="mt-1.5 size-2 shrink-0 rounded-full bg-(--chart-4)"></span>
						<div class="text-sm">
							<p class="font-medium tabular-nums">{tokens ? 100 - localShare : 0}% in the cloud</p>
							<p class="text-xs text-muted-foreground tabular-nums">{compact(cloudTokens)} tokens, spent {usd(summary?.totals.costUsd ?? 0)}</p>
						</div>
					</div>
				</div>
				{#if summary?.baseline}
					<p class="text-xs text-muted-foreground text-pretty">Savings price local tokens at {summary.baseline.name}’s rates, the cloud model you would otherwise use.</p>
				{/if}
			</div>
		</section>

		<!-- A calendar only reads at 90 days; shorter periods are a sliver the charts above already show. -->
		{#if period === "90"}
		<section class="flex flex-col gap-3" aria-label="Activity">
			<h2 class="font-heading text-sm font-medium">Activity</h2>
			<GithubCalendar
				days={series.map((d) => ({ date: d.date, count: d.tokens }))}
				size="sm"
				tone="primary"
				showTotal={false}
				labels={{ grid: "Tokens per day", contribution: "token", contributions: "tokens" }}
			/>
		</section>
		{/if}

		<div class="grid gap-6 lg:grid-cols-2">
			{#if summary?.models.length}
				<section class="flex flex-col gap-3" aria-label="By model">
					<h2 class="font-heading text-sm font-medium">By model</h2>
					<ul class="flex flex-col gap-1 rounded-2xl bg-muted p-2">
						{#each summary.models as m (m.model)}
							{@const t = m.input + m.output}
							<li class="flex flex-col gap-1.5 rounded-xl px-2.5 py-2">
								<div class="flex items-center gap-2 text-sm">
									<span class="min-w-0 flex-1 truncate font-medium" title={m.model}>{modelLabel(m.model)}</span>
									<Badge size="sm" variant="secondary">{m.local ? "On this computer" : "Cloud"}</Badge>
									<span class="w-20 text-end text-xs tabular-nums text-muted-foreground">{m.local ? `saved ${usd(m.savedUsd)}` : usd(m.costUsd)}</span>
								</div>
								<div class="flex items-center gap-2">
									<div class="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/[0.08]">
										<span class="block h-full rounded-full {m.local ? 'bg-(--chart-3)' : 'bg-(--chart-4)'}" style:width="{(t / maxModel) * 100}%"></span>
									</div>
									<span class="w-16 text-end text-xs tabular-nums text-muted-foreground">{compact(t)}</span>
								</div>
							</li>
						{/each}
					</ul>
				</section>
			{/if}
			{#if agents.length}
				<section class="flex flex-col gap-3" aria-label="By agent">
					<h2 class="font-heading text-sm font-medium">By agent</h2>
					<ul class="flex flex-col gap-1 rounded-2xl bg-muted p-2">
						{#each agents as a (a.agent)}
							{@const t = a.input + a.output}
							<li class="flex flex-col gap-1.5 rounded-xl px-2.5 py-2">
								<div class="flex items-center gap-2 text-sm">
									<span class="min-w-0 flex-1 truncate font-medium capitalize">{a.agent}</span>
									<span class="text-xs tabular-nums text-muted-foreground">{compact(a.calls)} calls</span>
								</div>
								<div class="flex items-center gap-2">
									<div class="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/[0.08]">
										<span class="block h-full rounded-full bg-primary/70" style:width="{(t / maxAgent) * 100}%"></span>
									</div>
									<span class="w-16 text-end text-xs tabular-nums text-muted-foreground">{compact(t)}</span>
								</div>
							</li>
						{/each}
					</ul>
				</section>
			{/if}
		</div>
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
