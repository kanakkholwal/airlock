<script lang="ts">
  import type { Component, Snippet } from "svelte";
  import { CopyButton } from "@airlock/ui/components/ui/copy-button/index.js";
  import type { Brand } from "#lib/brands.js";
  import BrandMark from "#lib/components/app/brand/brand-mark.svelte";

  // Decision (product): every model, whatever its source, opens on the same header: where it comes
  // from, its name, its state, and the one action that matters next on the right.
  let {
    title,
    provider,
    avatar,
    icon,
    copyText,
    byline,
    badges,
    actions,
  }: {
    title: string;
    /** Where the model comes from; `icon` stands in when it comes from no provider. */
    provider?: Brand;
    /** The publisher's cached avatar, shown in place of the provider logo. */
    avatar?: string | null;
    icon?: Component<{ size?: number }>;
    /** Full id to copy, such as `Qwen/Qwen3-4B-GGUF`. */
    copyText?: string | null;
    byline?: Snippet;
    badges?: Snippet;
    actions?: Snippet;
  } = $props();
</script>

<header class="flex flex-wrap items-start gap-x-4 gap-y-3 px-6 pt-5">
  <BrandMark src={avatar} brand={provider} {icon} size="lg" />
  <div class="flex min-w-0 flex-1 flex-col gap-1.5">
    <div class="flex min-w-0 flex-col">
      {#if byline}<div class="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">{@render byline()}</div>{/if}
      <div class="flex min-w-0 items-center gap-1">
        <h2 class="min-w-0 truncate text-lg font-semibold tracking-[-0.01em]" title={title}>{title}</h2>
        {#if copyText}<CopyButton text={copyText} iconOnly label={`Copy ${copyText}`} class="shrink-0" />{/if}
      </div>
    </div>
    {#if badges}<div class="flex flex-wrap items-center gap-1.5 empty:hidden">{@render badges()}</div>{/if}
  </div>
  {#if actions}<div class="flex shrink-0 items-center gap-1.5">{@render actions()}</div>{/if}
</header>
