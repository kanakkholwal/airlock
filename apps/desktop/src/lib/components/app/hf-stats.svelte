<script lang="ts">
  import IconClock from "@tabler/icons-svelte-runes/icons/clock";
  import IconDownload from "@tabler/icons-svelte-runes/icons/download";
  import IconHeart from "@tabler/icons-svelte-runes/icons/heart";
  import { formatCount } from "#lib/hf-compat.js";

  let { downloads, likes, updated }: { downloads: number; likes: number; updated?: string | null } = $props();
  const when = $derived(updated ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(updated)) : "");
</script>

<span class="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-muted-foreground tabular-nums">
  <span class="flex items-center gap-1" title="Downloads"><IconDownload size={14} />{formatCount(downloads)}</span>
  <span class="flex items-center gap-1" title="Likes"><IconHeart size={14} />{formatCount(likes)}</span>
  {#if when}<span class="flex items-center gap-1" title="Last updated"><IconClock size={14} />{when}</span>{/if}
</span>
