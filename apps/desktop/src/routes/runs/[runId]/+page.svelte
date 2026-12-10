<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { ArrowLeftIcon } from "@solar-icons/svelte/linear";
  import { desktopRunSource } from "#lib/run-source.js";
  import PageScroll from "#lib/components/app/page-scroll.svelte";
  import { type AgentActivity, cost, flatten, RunScreen, statusWord, tokens } from "@airlock/ui/components/agents/run-inspector/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";

  const runId = $derived(page.params.runId ?? "");
  let shown = $state<AgentActivity | null>(null);
  const summary = $derived.by(() => {
    if (!shown) return "";
    const helpers = flatten(shown).length - 1;
    return [statusWord(shown.status), tokens(shown.stats.tokens), cost(shown.usage?.costUsd), helpers ? `${helpers} helpers` : ""]
      .filter(Boolean)
      .join(" · ");
  });
</script>

<PageScroll>
  <div class="mx-auto flex w-full max-w-3xl flex-col gap-4 px-6 py-8">
    <header class="flex items-center gap-2">
      <Button variant="ghost" size="icon" aria-label="Back to activity" onclick={() => goto("/runs")}><ArrowLeftIcon size={20} /></Button>
      <div class="min-w-0 flex-1">
        <h1 class="truncate font-heading text-lg">Run</h1>
        <p class="truncate text-sm text-muted-foreground" aria-live="polite">{summary}</p>
      </div>
    </header>
    {#key runId}
      <RunScreen source={desktopRunSource} {runId} onNavigate={(id) => goto(`/runs/${encodeURIComponent(id)}`)} onChange={(r) => (shown = r)} />
    {/key}
  </div>
</PageScroll>
