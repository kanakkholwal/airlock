<script lang="ts">
  import { LockKeyholeUnlockedIcon } from "@solar-icons/svelte/linear";
  import type { Artifact } from "../../../../bindings";
  import { library } from "#lib/library.svelte.js";
  import BrandMark from "#lib/components/app/brand/brand-mark.svelte";
  import { Badge } from "@airlock/ui/components/ui/badge/index.js";
  import { kindIcon } from "./kinds";

  // Decision (product): a row shows what it is, its first words and when; only shareable items
  // get a mark, since private is the default and marking every row would be noise.
  let { item, selected, onselect }: { item: Artifact; selected: boolean; onselect: () => void } = $props();

  const job = $derived(library.jobFor(item.id));
  const time = $derived(new Date(item.created_ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }));
</script>

<button
  type="button"
  aria-current={selected ? "true" : undefined}
  data-entry
  onclick={onselect}
  class="flex w-full min-w-0 items-start gap-3 rounded-xl px-2.5 py-2.5 text-start outline-none transition-colors duration-150 hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring aria-[current=true]:bg-background dark:aria-[current=true]:bg-card"
>
  <BrandMark icon={kindIcon(item.kind)} />
  <span class="flex min-w-0 flex-1 flex-col gap-0.5">
    <span class="flex items-center gap-2">
      <span class="min-w-0 flex-1 truncate text-sm font-medium">{item.title}</span>
      <span class="shrink-0 text-xs text-muted-foreground tabular-nums">{time}</span>
    </span>
    <span class="line-clamp-2 text-xs text-muted-foreground text-pretty">{item.preview}</span>
    {#if job || item.privacy === "shareable"}
      <span class="mt-1 flex items-center gap-1.5">
        {#if job}<Badge size="sm" variant="info" class="tabular-nums">{job.step} {Math.round(job.percent)}%</Badge>{/if}
        {#if item.privacy === "shareable"}<Badge size="sm" variant="warning"><LockKeyholeUnlockedIcon size={12} />Shareable</Badge>{/if}
      </span>
    {/if}
  </span>
</button>
