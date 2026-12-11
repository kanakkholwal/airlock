<script lang="ts">
  import IconChevronRight from "@tabler/icons-svelte-runes/icons/chevron-right";
  import IconLockOpen from "@tabler/icons-svelte-runes/icons/lock-open";
  import IconSearch from "@tabler/icons-svelte-runes/icons/search";
  import { Badge } from "@airlock/ui/components/ui/badge/index.js";
  import { ScrollArea } from "@airlock/ui/components/ui/scroll-area/index.js";
  import type { Artifact } from "../../../bindings";
  import type { CategoryId } from "#lib/mention.js";
  import KindIcon from "#lib/components/app/kind-icon.svelte";

  // Suggestions for an @ mention: first the groups, then the things in one. It is drawn above the
  // composer and driven from the keyboard by the composer, so the text box keeps focus.
  export type MentionRow =
    | { type: "group"; id: CategoryId; label: string }
    | { type: "item"; item: Artifact };

  let {
    rows,
    active,
    onpick,
    heading,
    empty,
  }: {
    rows: MentionRow[];
    active: number;
    onpick: (row: MentionRow) => void;
    /** The group being browsed, shown above its items. */
    heading?: string;
    empty: string;
  } = $props();
</script>

<div
  class="absolute right-2 bottom-full left-2 z-30 mb-2 overflow-hidden rounded-2xl bg-popover p-1.5 shadow-(--overlay-shadow) motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-150"
  role="listbox"
  aria-label={heading ?? "Mention from your library"}
>
  <p class="flex h-7 items-center px-2.5 text-xs font-medium text-muted-foreground">{heading ?? "From your library"}</p>
  {#if rows.length === 0}
    <p class="flex items-center gap-2 px-2.5 py-2 text-sm text-muted-foreground"><IconSearch size={14} />{empty}</p>
  {:else}
    <ScrollArea maxHeight="18rem" scrollbar="hover">
      <div class="flex flex-col gap-0.5">
        {#each rows as row, i (row.type === "group" ? `g:${row.id}` : row.item.id)}
          <button
            type="button"
            role="option"
            aria-selected={i === active}
            class="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors duration-100 aria-selected:bg-foreground/[0.06] hover:bg-foreground/[0.04]"
            onmousedown={(e) => {
              e.preventDefault();
              onpick(row);
            }}
          >
            <span class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-foreground/[0.05] text-muted-foreground">
              <KindIcon kind={row.type === "group" ? row.id : row.item.kind} size={16} />
            </span>
            {#if row.type === "group"}
              <span class="min-w-0 flex-1 text-sm font-medium">{row.label}</span>
              <IconChevronRight size={14} class="shrink-0 text-muted-foreground" />
            {:else}
              <span class="flex min-w-0 flex-1 flex-col">
                <span class="truncate text-sm font-medium">{row.item.title}</span>
                <span class="truncate text-xs text-muted-foreground">{row.item.preview}</span>
              </span>
              <!-- Private is the default, so only a shareable item gets a mark, as in the library. -->
              {#if row.item.kind !== "file" && row.item.privacy === "shareable"}
                <Badge size="sm" variant="warning" class="shrink-0"><IconLockOpen size={12} />Shareable</Badge>
              {/if}
            {/if}
          </button>
        {/each}
      </div>
    </ScrollArea>
  {/if}
</div>
