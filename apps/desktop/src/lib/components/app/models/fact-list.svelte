<script lang="ts">
  let { facts }: { facts: { label: string; value: string | null | undefined | false }[] } = $props();
  const shown = $derived(facts.filter((f): f is { label: string; value: string } => !!f.value));
</script>

{#if shown.length > 0}
  <dl class="grid max-w-xl grid-cols-[auto_minmax(0,1fr)] gap-x-8 gap-y-2.5 text-sm">
    {#each shown as f (f.label)}
      <dt class="text-muted-foreground">{f.label}</dt>
      <dd class="min-w-0 font-medium text-pretty tabular-nums">{f.value}</dd>
    {/each}
  </dl>
{/if}
