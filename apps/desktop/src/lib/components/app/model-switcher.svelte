<script lang="ts" module>
  import type { Component } from "svelte";

  export type SwitcherItem = { id: string; name: string; meta?: string };
  export type SwitcherTab = {
    id: string;
    label: string;
    icon: Component<{ size?: number }>;
    items: SwitcherItem[];
    loading?: boolean;
    empty: string;
    action?: { label: string; href: string };
  };
  export type SwitcherValue = { tab: string; item: string };
</script>

<script lang="ts">
  import IconChevronDown from "@tabler/icons-svelte-runes/icons/chevron-down";
  import IconChevronRight from "@tabler/icons-svelte-runes/icons/chevron-right";
  import IconSearch from "@tabler/icons-svelte-runes/icons/search";
  import { cn } from "@airlock/ui/lib/cn.js";
  import { Popover, PopoverContent, PopoverTrigger } from "@airlock/ui/components/ui/popover/index.js";
  import { ScrollArea } from "@airlock/ui/components/ui/scroll-area/index.js";
  import { Skeleton } from "@airlock/ui/components/ui/skeleton/index.js";

  // Decision (product): one rail per place a model can run, this computer first, then each linked
  // account. The rail answers "where", the list answers "which", so a growing list of providers
  // never turns into one long mixed menu. It opens upward because it sits in the composer.
  let {
    tabs,
    value,
    onselect,
    ontab,
  }: {
    tabs: SwitcherTab[];
    value: SwitcherValue | null;
    onselect: (tab: string, item: string) => void;
    /** Called when a tab is shown, so its models can load on demand. */
    ontab?: (tab: string) => void;
  } = $props();

  let open = $state(false);
  let query = $state("");
  let shown = $state<string | null>(null);

  const activeId = $derived(shown ?? value?.tab ?? tabs[0]?.id);
  const active = $derived(tabs.find((t) => t.id === activeId) ?? tabs[0]);
  // The closed picker shows where the model runs (its provider's mark) next to its name.
  const selectedTab = $derived(value ? tabs.find((t) => t.id === value.tab) : undefined);
  const selected = $derived(selectedTab?.items.find((i) => i.id === value?.item));
  const filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    const items = active?.items ?? [];
    return q ? items.filter((i) => i.name.toLowerCase().includes(q)) : items;
  });
  const radioValue = $derived(value && value.tab === active?.id ? value.item : "");

  function show(id: string) {
    shown = id;
    query = "";
    ontab?.(id);
  }

  // Arrow keys move between models, as in any radio group.
  function move(e: KeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const rows = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>("[data-option]")];
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    e.preventDefault();
    rows[Math.min(rows.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
  }

  function setOpen(next: boolean) {
    open = next;
    shown = null;
    query = "";
    if (next && active) ontab?.(active.id);
  }
</script>

<Popover bind:open={() => open, setOpen}>
  <PopoverTrigger
    class="flex h-8 max-w-52 items-center gap-1.5 rounded-xl px-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
    aria-label="Choose a model"
  >
    {#if selectedTab}<span class="shrink-0"><selectedTab.icon size={15} /></span>{/if}
    <span class="truncate">{selected?.name ?? "Choose a model"}</span>
    <IconChevronDown size={14} class="shrink-0" />
  </PopoverTrigger>
  <!-- Fixed width and a bounded height, so switching providers never makes the panel jump. -->
  <PopoverContent side="top" align="end" class="flex h-[min(22rem,60dvh)] min-h-56 w-[26rem] max-w-[calc(100vw-2rem)] gap-0 p-1.5">
    <div role="tablist" aria-orientation="vertical" aria-label="Where the model runs" class="flex flex-col gap-1 rounded-xl bg-muted/60 p-1">
      {#each tabs as t (t.id)}
        <button
          type="button"
          role="tab"
          aria-selected={t.id === active?.id}
          aria-label={t.label}
          title={t.label}
          class={cn(
            "grid size-9 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            t.id === active?.id && "bg-background text-foreground shadow-xs",
          )}
          onclick={() => show(t.id)}
        >
          <t.icon size={18} />
        </button>
      {/each}
    </div>

    <div class="flex min-w-0 flex-1 flex-col ps-1.5">
      <div class="flex h-9 shrink-0 items-center gap-2 px-2">
        <span class="truncate text-sm text-muted-foreground">{active?.label ?? "Models"}</span>
        <label class="ms-auto flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
          <input
            bind:value={query}
            placeholder="Quick search"
            aria-label="Search models"
            class="w-28 min-w-0 bg-transparent text-end outline-none placeholder:text-muted-foreground"
          />
          <IconSearch size={14} class="shrink-0" />
        </label>
      </div>

      <div class="min-h-0 flex-1">
        {#if active?.loading && active.items.length === 0}
          <div class="flex flex-col gap-2 px-2 py-1.5" role="status" aria-label="Loading models">
            {#each [70, 55, 62, 48] as w (w)}<Skeleton class="h-8 rounded-lg" style="width: {w}%" />{/each}
          </div>
        {:else if filtered.length === 0}
          <p class="px-2 py-3 text-sm text-muted-foreground text-pretty">{query ? "Nothing matches." : active?.empty}</p>
        {:else}
          <ScrollArea maxHeight="100%" scrollbar="hover" class="h-full">
            <!-- svelte-ignore a11y_interactive_supports_focus -->
            <div role="radiogroup" aria-label={`Models on ${active?.label ?? ""}`} class="flex flex-col gap-0.5 pe-1" onkeydown={move}>
              {#each filtered as item (item.id)}
                {@const checked = radioValue === item.id}
                <button
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  tabindex={checked || (!radioValue && item === filtered[0]) ? 0 : -1}
                  data-option
                  title={item.name}
                  class="group flex h-9 w-full min-w-0 items-center gap-2.5 rounded-lg px-2 text-start text-sm outline-none transition-colors duration-100 hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring aria-checked:bg-foreground/[0.06] aria-checked:font-medium"
                  onclick={() => {
                    if (active) onselect(active.id, item.id);
                    setOpen(false);
                  }}
                >
                  {#if active}<span class="shrink-0 text-muted-foreground"><active.icon size={15} /></span>{/if}
                  <span class="min-w-0 flex-1 truncate">{item.name}</span>
                  {#if item.meta}<span class="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">{item.meta}</span>{/if}
                  <span
                    aria-hidden="true"
                    class="grid size-4 shrink-0 place-items-center rounded-full border border-border-strong transition-colors group-aria-checked:border-primary group-aria-checked:bg-primary"
                  >
                    <span class="size-1.5 rounded-full bg-primary-foreground opacity-0 transition-opacity group-aria-checked:opacity-100"></span>
                  </span>
                </button>
              {/each}
            </div>
          </ScrollArea>
        {/if}
      </div>

      {#if active?.action}
        <a
          href={active.action.href}
          class="mt-1 flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
        >
          {active.action.label}<IconChevronRight size={13} />
        </a>
      {/if}
    </div>
  </PopoverContent>
</Popover>
