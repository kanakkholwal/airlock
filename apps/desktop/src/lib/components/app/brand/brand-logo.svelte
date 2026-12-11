<script lang="ts">
  import type { Brand } from "#lib/brands.js";

  let { brand, size = 16, class: className = "" }: { brand: Brand; size?: number | string; class?: string } = $props();
</script>

{#if brand.image}
  <img src={brand.image} alt={brand.title} width={size} height={size} class="shrink-0 rounded-[22%] object-contain {className}" />
{:else}
  <svg viewBox={brand.viewBox} width={size} height={size} role="img" aria-label={brand.title} class="shrink-0 {className}">
    {#each brand.paths as p, i (i)}
      <path d={p.d} fill={p.fill} fill-rule={p.evenOdd ? "evenodd" : undefined} clip-rule={p.evenOdd ? "evenodd" : undefined} />
    {/each}
  </svg>
{/if}
