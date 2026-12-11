<script lang="ts">
  import type { Component } from "svelte";
  import type { Brand } from "#lib/brands.js";
  import BrandLogo from "./brand-logo.svelte";

  // A publisher avatar when one is cached, else the provider's logo, else an icon.
  let {
    src,
    brand,
    icon: Icon,
    size = "md",
  }: { src?: string | null; brand?: Brand; icon?: Component<{ size?: number }>; size?: "sm" | "md" | "lg" } = $props();

  const box = $derived({ sm: "size-6 rounded-md", md: "size-8 rounded-lg", lg: "size-10 rounded-xl" }[size]);
  const glyph = $derived({ sm: 14, md: 18, lg: 22 }[size]);
</script>

{#if src}
  <img {src} alt="" class="shrink-0 bg-foreground/[0.06] object-cover {box}" />
{:else if brand}
  <span class="flex shrink-0 items-center justify-center bg-foreground/[0.06] {box}"><BrandLogo {brand} size={glyph} /></span>
{:else if Icon}
  <span class="flex shrink-0 items-center justify-center bg-foreground/[0.06] text-muted-foreground {box}"><Icon size={glyph - 2} /></span>
{/if}
