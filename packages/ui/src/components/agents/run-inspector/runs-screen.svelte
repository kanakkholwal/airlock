<script lang="ts">
import IconHistory from "@tabler/icons-svelte-runes/icons/history";
import type { Snippet } from "svelte";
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
import { Button } from "../../ui/button/index.js";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../../ui/empty/index.js";
import { Skeleton } from "../../ui/skeleton/index.js";
import {
	AgentList,
	AgentListContent,
	AgentListHeader,
	AgentListHeading,
	AgentListItem,
	AgentListMeta,
	AgentListName,
	AgentListRows,
	AgentListStatus,
	AgentListTitle,
	AgentListTrigger,
} from "../agent-list/index.js";
import { agentStatus, cost, statusWord, tokens } from "./format";
import type { RunSource, RunSummary } from "./types";

/** The runs list body: every run newest first, each opening onto a link to its activity. */
let {
	source,
	href,
	initial = null,
	when = (iso: string) => new Date(iso).toLocaleString(),
	empty,
}: {
	source: RunSource;
	/** Where a run's activity page lives in this app. */
	href: (runId: string) => string;
	initial?: RunSummary[] | null;
	/** How a start time reads; apps pass their own relative format. */
	when?: (iso: string) => string;
	/** The empty state's next action, such as a link back to the chat. */
	empty?: Snippet;
} = $props();

const TRIGGER = { chat: "Chat", email: "Email", approval: "After your approval", schedule: "Scheduled", delegate: "Helper" } as const;

let runs = $state<RunSummary[] | null>(null);
let confirmClear = $state(false);
let clearing = $state(false);

async function clear() {
	if (!source.clear) return;
	clearing = true;
	try {
		await source.clear();
		confirmClear = false;
		await load();
	} catch (e) {
		error = e instanceof Error ? e.message : "Run history could not be cleared.";
	} finally {
		clearing = false;
	}
}
let error = $state<string>();
let open = $state<string | null>(null);

async function load() {
	try {
		runs = await source.list();
		error = undefined;
	} catch (e) {
		error = e instanceof Error ? e.message : "Runs could not be loaded.";
	}
}

$effect.pre(() => {
	runs = initial;
	if (!initial) void load();
});
</script>

{#if error}
	<Alert variant="destructive">
		<AlertTitle>Could not load runs</AlertTitle>
		<AlertDescription>
			<p>{error}</p>
			<Button size="sm" variant="secondary" class="mt-2" onclick={load}>Try again</Button>
		</AlertDescription>
	</Alert>
{:else if runs === null}
	<div class="flex flex-col gap-3 rounded-2xl bg-card p-4" aria-busy="true" aria-label="Loading runs">
		{#each [0, 1, 2] as i (i)}
			<div class="flex items-center gap-3">
				<Skeleton shape="circle" width="1rem" height="1rem" />
				<Skeleton width={i === 0 ? "55%" : "35%"} />
			</div>
		{/each}
	</div>
{:else if runs.length === 0}
	<Empty class="pt-[10dvh]">
		<EmptyHeader>
			<EmptyMedia variant="icon"><IconHistory size={20} /></EmptyMedia>
			<EmptyTitle>No runs yet</EmptyTitle>
			<EmptyDescription>Each time the agent works, the run shows here with every step it took.</EmptyDescription>
		</EmptyHeader>
		{@render empty?.()}
	</Empty>
{:else}
	<AgentList value={open} onValueChange={(next) => (open = next)}>
		<AgentListHeader>
			<AgentListTitle>Latest runs</AgentListTitle>
			{#if source.clear}<Button size="sm" variant="ghost" class="ms-auto" onclick={() => (confirmClear = true)}>Clear history</Button>{/if}
		</AgentListHeader>
		<AgentListRows>
			{#each runs as run (run.id)}
				<AgentListItem value={run.id} status={agentStatus(run.status)}>
					<AgentListTrigger>
						<AgentListStatus />
						<AgentListHeading>
							<AgentListName>{TRIGGER[run.trigger]} · {when(run.startedAt)}</AgentListName>
							<AgentListMeta>
								{[statusWord(run.status), tokens(run.usage.input + run.usage.output), cost(run.usage.costUsd), run.helpers.length ? `${run.helpers.length} helpers` : ""]
									.filter(Boolean)
									.join(" · ")}
							</AgentListMeta>
						</AgentListHeading>
					</AgentListTrigger>
					<AgentListContent>
						<div class="flex flex-col items-start gap-2 py-2">
							{#if run.error}<p class="text-sm text-muted-foreground">{run.error}</p>{/if}
							<Button size="sm" href={href(run.id)}>Open its activity</Button>
						</div>
					</AgentListContent>
				</AgentListItem>
			{/each}
		</AgentListRows>
	</AgentList>
{/if}

<AlertDialog bind:open={confirmClear}>
	<AlertDialogContent>
		<AlertDialogHeader>
			<AlertDialogTitle>Clear run history?</AlertDialogTitle>
			<AlertDialogDescription>Finished runs and every step they took are deleted. Chats and usage totals stay; a run in progress is kept.</AlertDialogDescription>
		</AlertDialogHeader>
		<AlertDialogFooter>
			<AlertDialogCancel>Keep it</AlertDialogCancel>
			<AlertDialogAction destructive disabled={clearing} onclick={clear}>Clear history</AlertDialogAction>
		</AlertDialogFooter>
	</AlertDialogContent>
</AlertDialog>
