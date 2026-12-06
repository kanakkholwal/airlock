<script lang="ts">
  import { enhance } from "$app/forms";
  import { goto } from "$app/navigation";
  import AgentRow from "#lib/app/AgentRow.svelte";
  import { titleOf } from "#lib/app/format.js";
  import MobileBar from "#lib/app/MobileBar.svelte";
  import AgentComposer from "#lib/app/AgentComposer.svelte";
  import { IDEAS, TOOLS } from "#lib/app/composer-menu.js";
  import { Badge } from "@airlock/ui/components/ui/badge/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";

  /* Decision (product): this screen has one job, getting an agent built. Why open it: to make
     something. What next: the builder, then a chat with the new agent. Left out: charts, usage and
     a feature tour, since there is no real data behind them yet. The system carries the hard part:
     it picks the capabilities and you only approve. */

  let { data, form } = $props();
  const first = $derived(data.agents.length === 0);
  const SUGGESTIONS = [
    "Brief me every morning on the sites I follow",
    "Summarize anything I paste into it",
    "Draft replies to my emails and ask before sending",
  ];

  const build = (text: string) => goto(`/app/new?q=${encodeURIComponent(text)}`);
  let adding = $state("");
</script>

<svelte:head><title>Airlock Cloud</title></svelte:head>

<MobileBar />

<div class="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
  <div class="mx-auto flex w-full max-w-2xl flex-col gap-12 px-5 pt-[clamp(1.5rem,12dvh,6rem)] pb-16">
    <section class="flex flex-col gap-5">
      <div class="flex flex-col gap-1">
        <h1 class="font-semibold text-[clamp(1.375rem,1.1rem+1vw,1.75rem)] leading-tight tracking-normal text-balance">
          {first ? "What should your first agent do?" : "What should the next one do?"}
        </h1>
        <p class="text-pretty text-muted-foreground text-sm">Describe the job in a sentence. You review the agent before it exists.</p>
      </div>

      <div class="flex flex-col gap-3">
        <AgentComposer
          placeholder="Brief me every morning on the sites I follow"
          label="Describe your agent"
          minRows={2}
          note="Agents only get what you give them. Sending waits for your OK."
          sections={[
            { label: "Add", items: IDEAS },
            { label: "Tools", items: TOOLS },
          ]}
          onSubmit={build}
        />
        <div class="flex flex-wrap gap-1.5" role="group" aria-label="Start from an idea">
          {#each SUGGESTIONS as text (text)}
            <Button type="button" variant="secondary" size="sm" roundness="full" onclick={() => build(text)}>{text}</Button>
          {/each}
        </div>
      </div>
    </section>

    {#if data.agents.length}
      <section class="flex flex-col gap-1" aria-labelledby="recent">
        <h2 id="recent" class="px-2 pb-1 font-medium text-muted-foreground text-xs">Recent</h2>
        <ul class="flex flex-col">
          {#each data.agents.slice(0, 3) as agent (agent.name)}
            <li><AgentRow {agent} href="/app/chats/{encodeURIComponent(agent.name)}" /></li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if data.templates.length}
      <section class="flex flex-col gap-1" aria-labelledby="templates">
        <h2 id="templates" class="px-2 pb-1 font-medium text-muted-foreground text-xs">Start from a template</h2>
        {#if form?.error}<p class="px-2 text-destructive text-sm" role="alert">{form.error}</p>{/if}
        <ul class="flex flex-col">
          {#each data.templates as template (template.name)}
            <li class="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-accent/50">
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2">
                  <h3 class="font-medium text-[0.8125rem]">{titleOf(template.name)}</h3>
                  {#each template.capabilities as cap (cap)}<Badge>{cap}</Badge>{/each}
                </div>
                <p class="line-clamp-1 text-muted-foreground text-xs">{template.description ?? template.instructions}</p>
              </div>
              <form
                method="POST"
                action="?/add"
                use:enhance={() => {
                  adding = template.name;
                  return async ({ result, update }) => {
                    adding = "";
                    if (result.type === "success" && typeof result.data?.added === "string") {
                      await goto(`/app/chats/${encodeURIComponent(result.data.added)}`, { invalidateAll: true });
                      return;
                    }
                    await update();
                  };
                }}
              >
                <input type="hidden" name="spec" value={JSON.stringify(template)} />
                <Button type="submit" variant="secondary" size="sm" loading={adding === template.name} loadingLabel="Adding">Add</Button>
              </form>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  </div>
</div>
