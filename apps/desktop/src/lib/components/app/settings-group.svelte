<script lang="ts">
  import type { Component, Snippet } from "svelte";
  import SectionHeader from "#lib/components/app/section-header.svelte";
  import { groupFill } from "#lib/components/app/surface.js";

  let {
    title,
    description,
    icon,
    id,
    children,
  }: {
    /** Left out when the page already names the section. */
    title?: string;
    description?: string;
    icon?: Component<{ size?: number | string; class?: string }>;
    id?: string;
    children: Snippet;
  } = $props();
  const fill = groupFill();
</script>

<section {id} class="flex scroll-mt-6 flex-col gap-3 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-300">
  {#if title}<SectionHeader {title} {description} {icon} />{/if}
  <div class="rounded-2xl {fill}">{@render children()}</div>
</section>
