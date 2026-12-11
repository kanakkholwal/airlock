<script lang="ts">
  import type { Component, Snippet } from "svelte";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import {
    SplitButton,
    SplitButtonAction,
    SplitButtonContent,
    SplitButtonItem,
    SplitButtonMenu,
    SplitButtonTrigger,
  } from "@airlock/ui/components/ui/split-button/index.js";

  // Decision (product): the next step is the button, its close alternatives sit behind the
  // chevron of the same control. With no alternatives it is a plain button, never a lone chevron.
  type Item = { label: string; onselect: () => void; icon?: Component<{ size?: number }>; destructive?: boolean; disabled?: boolean };
  let {
    onclick,
    items = [],
    variant = "default",
    disabled = false,
    menuLabel = "More actions",
    children,
  }: {
    onclick: () => void;
    items?: Item[];
    variant?: "default" | "secondary";
    disabled?: boolean;
    menuLabel?: string;
    children: Snippet;
  } = $props();
</script>

{#if items.length === 0}
  <Button size="sm" {variant} {disabled} {onclick}>{@render children()}</Button>
{:else}
  <SplitButton size="sm" {variant}>
    <SplitButtonAction {disabled} {onclick}>{@render children()}</SplitButtonAction>
    <SplitButtonMenu>
      <SplitButtonTrigger aria-label={menuLabel} />
      <SplitButtonContent align="end">
        {#each items as item (item.label)}
          <SplitButtonItem destructive={item.destructive} disabled={item.disabled} onSelect={item.onselect}>
            {#if item.icon}<item.icon size={16} />{/if}{item.label}
          </SplitButtonItem>
        {/each}
      </SplitButtonContent>
    </SplitButtonMenu>
  </SplitButton>
{/if}
