<script lang="ts">
  import { goto } from "$app/navigation";
  import { titleOf, when } from "#lib/app/format.js";
  import { cloudRunSource } from "#lib/app/run-source.js";
  import { RunsScreen } from "@airlock/ui/components/agents/run-inspector/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import IconArrowLeft from "@tabler/icons-svelte-runes/icons/arrow-left";

  let { data } = $props();

  const title = $derived(titleOf(data.agent.name));
  const base = $derived(`/app/chats/${encodeURIComponent(data.agent.name)}`);
  const source = $derived(cloudRunSource(data.agent.name));
</script>

<svelte:head><title>Runs · {title}</title></svelte:head>

<header class="flex items-center gap-2 px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
  <Button variant="ghost" size="icon" aria-label="Back to the conversation" onclick={() => goto(base)}><IconArrowLeft size={20} /></Button>
  <div class="min-w-0 flex-1">
    <h2 class="truncate font-heading font-semibold text-sm leading-tight">Runs</h2>
    <p class="truncate text-[0.6875rem] text-muted-foreground">{title}</p>
  </div>
</header>

<main class="mx-auto w-full max-w-3xl flex-1 overflow-y-auto px-4 pb-8">
  <RunsScreen {source} initial={data.runs} when={(iso) => when(iso)} href={(id) => `${base}/runs/${encodeURIComponent(id)}`}>
    {#snippet empty()}
      <Button variant="secondary" onclick={() => goto(base)}>Send it a message</Button>
    {/snippet}
  </RunsScreen>
</main>
