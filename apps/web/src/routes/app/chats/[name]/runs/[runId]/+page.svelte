<script lang="ts">
  import { goto } from "$app/navigation";
  import { titleOf, when } from "#lib/app/format.js";
  import { cloudRunSource } from "#lib/app/run-source.js";
  import { type AgentActivity, cost, flatten, RunScreen, statusWord, tokens } from "@airlock/ui/components/agents/run-inspector/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import IconArrowLeft from "@tabler/icons-svelte-runes/icons/arrow-left";

  let { data } = $props();

  const title = $derived(titleOf(data.agent.name));
  const runs = $derived(`/app/chats/${encodeURIComponent(data.agent.name)}/runs`);
  const source = $derived(cloudRunSource(data.agent.name));
  let shown = $state<AgentActivity | null>(null);
  const summary = $derived.by(() => {
    if (!shown) return "";
    const helpers = flatten(shown).length - 1;
    return [statusWord(shown.status), shown.startedAt ? when(shown.startedAt) : "", tokens(shown.stats.tokens), cost(shown.usage?.costUsd), helpers ? `${helpers} helpers` : ""]
      .filter(Boolean)
      .join(" · ");
  });
</script>

<svelte:head><title>Run · {title}</title></svelte:head>

<header class="flex items-center gap-2 px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
  <Button variant="ghost" size="icon" aria-label="Back to runs" onclick={() => goto(runs)}><IconArrowLeft size={20} /></Button>
  <div class="min-w-0 flex-1">
    <h2 class="truncate font-heading font-semibold text-sm leading-tight">{title}</h2>
    <p class="truncate text-[0.6875rem] text-muted-foreground" aria-live="polite">{summary}</p>
  </div>
</header>

<main class="mx-auto w-full max-w-3xl flex-1 overflow-y-auto px-4 pb-8">
  {#key data.run.runId}
    <RunScreen {source} runId={data.run.runId} initial={data.run} onNavigate={(id) => goto(`${runs}/${encodeURIComponent(id)}`)} onChange={(r) => (shown = r)} />
  {/key}
</main>
