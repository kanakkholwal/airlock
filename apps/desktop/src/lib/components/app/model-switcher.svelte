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
  import { AltArrowDownIcon, MagnifierIcon } from "@solar-icons/svelte/linear";
  import { cn } from "@airlock/ui/lib/cn.js";
  import { Popover, PopoverContent, PopoverTrigger } from "@airlock/ui/components/ui/popover/index.js";
  import { RadioGroup, RadioGroupItem } from "@airlock/ui/components/ui/radio-group/index.js";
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
  const selected = $derived(
    value ? tabs.find((t) => t.id === value.tab)?.items.find((i) => i.id === value.item) : undefined,
  );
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
    <span class="truncate">{selected?.name ?? "Choose a model"}</span>
    <AltArrowDownIcon size={14} />
  </PopoverTrigger>
  <PopoverContent side="top" align="end" class="flex w-[26rem] gap-0 p-1.5">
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

    <div class="flex min-w-0 flex-1 flex-col gap-1 ps-2">
      <div class="flex items-center gap-2 px-1 pt-1">
        <span class="truncate text-sm font-medium text-muted-foreground">{active?.label ?? "Models"}</span>
        <label class="ms-auto flex items-center gap-1 text-sm text-muted-foreground">
          <input
            bind:value={query}
            placeholder="Quick search"
            aria-label="Search models"
            class="w-28 bg-transparent text-end outline-none placeholder:text-muted-foreground/70"
          />
          <MagnifierIcon size={14} />
        </label>
      </div>

      {#if active?.loading && active.items.length === 0}
        <div class="flex flex-col gap-2 p-2">
          <Skeleton class="h-6 w-3/4" />
          <Skeleton class="h-6 w-2/3" />
          <Skeleton class="h-6 w-1/2" />
        </div>
      {:else if filtered.length === 0}
        <p class="px-2 py-4 text-sm text-muted-foreground">{query ? "Nothing matches." : active?.empty}</p>
      {:else}
        <ScrollArea maxHeight="18rem">
          <RadioGroup
            value={radioValue}
            aria-label={`Models on ${active?.label ?? ""}`}
            class="gap-0.5"
            size="sm"
          >
            {#each filtered as item (item.id)}
              <RadioGroupItem
                value={item.id}
                label={item.name}
                description={item.meta}
                class="w-full rounded-lg px-2 py-1.5 hover:bg-muted"
                onclick={() => {
                  if (active) onselect(active.id, item.id);
                  setOpen(false);
                }}
              />
            {/each}
          </RadioGroup>
        </ScrollArea>
      {/if}

      {#if active?.action}
        <a href={active.action.href} class="mt-auto rounded-lg px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
          {active.action.label}
        </a>
      {/if}
    </div>
  </PopoverContent>
</Popover>
