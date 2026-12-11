<script lang="ts">
  import type { Snippet } from "svelte";

  // Decision (product): the three or four facts that decide "can I use this here" sit in one row
  // under the name, each shown once. Everything else goes in the tab below.
  type Spec = { label: string; value: string | null | undefined | false; hint?: string; extra?: Snippet };
  let { specs }: { specs: Spec[] } = $props();
  const shown = $derived(specs.filter((s) => !!s.value));
</script>

{#if shown.length > 0}
  <dl class="grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-2 px-6 pt-4">
    {#each shown as s (s.label)}
      <div class="flex min-w-0 flex-col gap-1 rounded-xl bg-muted px-3.5 py-2.5" title={s.hint}>
        <dt class="text-xs text-muted-foreground">{s.label}</dt>
        <dd class="flex min-w-0 items-center gap-1.5 text-sm font-semibold tabular-nums">
          <span class="truncate">{s.value}</span>{@render s.extra?.()}
        </dd>
      </div>
    {/each}
  </dl>
{/if}
