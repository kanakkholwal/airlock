<script lang="ts">
  import type { Component } from "svelte";
  import {
    Composer,
    ComposerActions,
    ComposerContent,
    ComposerFooter,
    ComposerFooterEnd,
    ComposerFooterNote,
    ComposerFooterStart,
    ComposerMenuHint,
    ComposerMenuIcon,
    ComposerMenuItem,
    ComposerMenuLabel,
    ComposerMenuTitle,
    ComposerSubmit,
    type ComposerStatus,
  } from "@airlock/ui/components/agents/composer/index.js";

  /* Decision (product): one composer for every screen. Split design, so the field is the card and
     the footer sits under it; send lives inside the field. The plus menu offers ideas that fill the
     field (nothing is sent), and the note keeps the approval promise visible while typing. */

  type Item = { title: string; hint?: string; text: string; icon?: Component; tone?: string };
  type Section = { label: string; items: Item[] };

  let {
    placeholder,
    status = "idle",
    sections = [],
    actionsLabel = "Add",
    note = "Agents can make mistakes. Check important work.",
    minRows = 1,
    label,
    onSubmit,
    onRetry,
    onStop,
  }: {
    placeholder: string;
    status?: ComposerStatus;
    sections?: Section[];
    actionsLabel?: string;
    note?: string;
    minRows?: number;
    label?: string;
    onSubmit: (text: string) => void;
    onRetry?: () => void;
    onStop?: () => void;
  } = $props();

  let value = $state("");
</script>

<Composer variant="split" {status} bind:value onSubmit={(text) => onSubmit(text)} {onRetry} {onStop}>
  <ComposerContent {placeholder} {minRows} {label}><ComposerSubmit /></ComposerContent>
  <ComposerFooter>
    <ComposerFooterStart>
      {#if sections.length}
        <ComposerActions label={actionsLabel}>
          {#each sections as section (section.label)}
            <ComposerMenuLabel>{section.label}</ComposerMenuLabel>
            {#each section.items as item (item.title)}
              <ComposerMenuItem onSelect={() => (value = value ? `${value} ${item.text}` : item.text)}>
                {#if item.icon}
                  <ComposerMenuIcon>
                    <span class="grid size-5 place-items-center rounded-md {item.tone ?? ''}"><item.icon size={item.tone ? 12 : 16} /></span>
                  </ComposerMenuIcon>
                {/if}
                <ComposerMenuTitle>{item.title}</ComposerMenuTitle>
                {#if item.hint}<ComposerMenuHint>{item.hint}</ComposerMenuHint>{/if}
              </ComposerMenuItem>
            {/each}
          {/each}
        </ComposerActions>
      {/if}
    </ComposerFooterStart>
    <ComposerFooterNote>{note}</ComposerFooterNote>
    <ComposerFooterEnd />
  </ComposerFooter>
</Composer>
