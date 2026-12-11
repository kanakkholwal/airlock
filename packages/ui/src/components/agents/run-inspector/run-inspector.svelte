<script lang="ts">
import IconAlertTriangle from "@tabler/icons-svelte-runes/icons/alert-triangle";
import IconHistory from "@tabler/icons-svelte-runes/icons/history";
import { Alert, AlertDescription, AlertTitle } from "../../ui/alert/index.js";
import { Button } from "../../ui/button/index.js";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../../ui/empty/index.js";
import { Skeleton } from "../../ui/skeleton/index.js";
import {
	AgentList,
	AgentListContent,
	AgentListCount,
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
import { Trace } from "../trace/index.js";
import { agentMeta, agentStatus, flatten, statusWord } from "./format";
import RunInspectorStep from "./run-inspector-step.svelte";
import type { AgentActivity } from "./types";

/**
 * One run as its agent and the helpers it started, each opening onto the steps it took. Shared by
 * the web app and the desktop; it only draws what it is given, so either can feed it live.
 */
let {
	run,
	loading = false,
	error,
	onRetry,
	onDecide,
	title = "Agents in this run",
}: {
	run: AgentActivity | null;
	loading?: boolean;
	error?: string;
	onRetry?: () => void;
	/** Answers an approval the run is waiting on; without it, requests show read-only. */
	onDecide?: (approvalId: string, approve: boolean) => Promise<void>;
	title?: string;
} = $props();

const rows = $derived(run ? flatten(run) : []);
const working = $derived(rows.filter((r) => r.agent.status === "running").length);
// The run opens on itself; the person can then open any helper.
let open = $state<string | null>(null);
$effect.pre(() => {
	if (open === null && run) open = run.runId;
});
// Times keep counting while a run is live.
let now = $state(Date.now());
$effect(() => {
	if (!working) return;
	const timer = setInterval(() => (now = Date.now()), 1000);
	return () => clearInterval(timer);
});
</script>

{#if error}
	<Alert variant="destructive">
		<IconAlertTriangle size={18} />
		<AlertTitle>Could not load this run</AlertTitle>
		<AlertDescription>
			<p>{error}</p>
			{#if onRetry}<Button size="sm" variant="secondary" class="mt-2" onclick={onRetry}>Try again</Button>{/if}
		</AlertDescription>
	</Alert>
{:else if loading && !run}
	<div class="flex flex-col gap-3 rounded-2xl bg-card p-4" aria-busy="true" aria-label="Loading the run">
		{#each [0, 1, 2] as i (i)}
			<div class="flex items-center gap-3">
				<Skeleton shape="circle" width="1rem" height="1rem" />
				<Skeleton width={i === 0 ? "60%" : "40%"} />
			</div>
		{/each}
	</div>
{:else if !run}
	<Empty>
		<EmptyHeader>
			<EmptyMedia variant="icon"><IconHistory size={20} /></EmptyMedia>
			<EmptyTitle>No run to show</EmptyTitle>
			<EmptyDescription>Runs appear here once the agent has worked on something. Send it a message or run its job.</EmptyDescription>
		</EmptyHeader>
	</Empty>
{:else}
	<AgentList value={open} onValueChange={(next) => (open = next)}>
		<AgentListHeader>
			<AgentListTitle>{title}</AgentListTitle>
			<AgentListCount value={working} />
		</AgentListHeader>
		<AgentListRows>
			{#each rows as { agent, depth } (agent.runId)}
				<AgentListItem value={agent.runId} status={agentStatus(agent.status)}>
					<AgentListTrigger>
						<AgentListStatus />
						<AgentListHeading style={depth ? `padding-inline-start: ${depth * 1}rem` : undefined}>
							<AgentListName>{agent.task ?? agent.agent}</AgentListName>
							<AgentListMeta>{statusWord(agent.status)} · {agentMeta(agent, now)}</AgentListMeta>
						</AgentListHeading>
					</AgentListTrigger>
					<AgentListContent>
						{#if agent.steps.length}
							<Trace>
								{#each agent.steps as step (step.seq)}
									<!-- Only a run still in progress can take an answer; a finished or interrupted one cannot. -->
									<RunInspectorStep
										{step}
										live={agent.status === "running"}
										onDecide={agent.status === "running" || agent.status === "waiting" ? onDecide : undefined}
									/>
								{/each}
							</Trace>
						{:else}
							<p class="px-1 py-2 text-sm text-muted-foreground">
								{agent.status === "running" ? "Thinking. Steps show here as it uses tools." : "It answered without using any tools."}
							</p>
						{/if}
					</AgentListContent>
				</AgentListItem>
			{/each}
		</AgentListRows>
	</AgentList>
{/if}
