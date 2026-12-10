<script lang="ts">
  import { goto } from "$app/navigation";
  import { titleOf, when } from "#lib/app/format.js";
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
  } from "@airlock/ui/components/agents/agent-list/index.js";
  import { agentStatus, cost, statusWord, tokens } from "@airlock/ui/components/agents/run-inspector/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@airlock/ui/components/ui/empty/index.js";
  import { ArrowLeftIcon, HistoryIcon } from "@solar-icons/svelte/linear";

  let { data } = $props();

  const title = $derived(titleOf(data.agent.name));
  const base = $derived(`/app/chats/${encodeURIComponent(data.agent.name)}`);
  const TRIGGER = { chat: "Chat", email: "Email", approval: "After your approval", schedule: "Scheduled", delegate: "Helper" } as const;
  let open = $state<string | null>(null);
</script>

<svelte:head><title>Runs · {title}</title></svelte:head>

<header class="flex items-center gap-2 px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
  <Button variant="ghost" size="icon" aria-label="Back to the conversation" onclick={() => goto(base)}><ArrowLeftIcon size={20} /></Button>
  <div class="min-w-0 flex-1">
    <h2 class="truncate font-heading font-semibold text-sm leading-tight">Runs</h2>
    <p class="truncate text-[0.6875rem] text-muted-foreground">{title}</p>
  </div>
</header>

<main class="mx-auto w-full max-w-3xl flex-1 overflow-y-auto px-4 pb-8">
  {#if data.runs.length === 0}
    <Empty class="pt-[10dvh]">
      <EmptyHeader>
        <EmptyMedia variant="icon"><HistoryIcon size={20} /></EmptyMedia>
        <EmptyTitle>No runs yet</EmptyTitle>
        <EmptyDescription>Each time {title} works, from a chat, an email or its schedule, the run shows here with every step it took.</EmptyDescription>
      </EmptyHeader>
      <Button variant="secondary" onclick={() => goto(base)}>Send it a message</Button>
    </Empty>
  {:else}
    <AgentList value={open} onValueChange={(next) => (open = next)}>
      <AgentListHeader><AgentListTitle>Latest runs</AgentListTitle></AgentListHeader>
      <AgentListRows>
        {#each data.runs as run (run.id)}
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
                <Button size="sm" href={`${base}/runs/${encodeURIComponent(run.id)}`}>Open its activity</Button>
              </div>
            </AgentListContent>
          </AgentListItem>
        {/each}
      </AgentListRows>
    </AgentList>
  {/if}
</main>
