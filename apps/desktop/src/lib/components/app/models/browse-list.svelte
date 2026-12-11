<script lang="ts">
  import IconCloudPlus from "@tabler/icons-svelte-runes/icons/cloud-plus";
  import IconAlertTriangle from "@tabler/icons-svelte-runes/icons/alert-triangle";
  import IconFileImport from "@tabler/icons-svelte-runes/icons/file-import";
  import IconSearch from "@tabler/icons-svelte-runes/icons/search";
  import IconAdjustmentsHorizontal from "@tabler/icons-svelte-runes/icons/adjustments-horizontal";
  import { BRANDS, brandFor } from "#lib/brands.js";
  import BrandLogo from "#lib/components/app/brand/brand-logo.svelte";
  import { open as pickFile } from "@tauri-apps/plugin-dialog";
  import type { ModelKind } from "../../../../bindings";
  import { connections } from "#lib/connections.svelte.js";
  import { explore, type ExploreSort } from "#lib/explore.svelte.js";
  import { llm } from "#lib/llm.svelte.js";
  import { kindLabel, type CloudKind, type Entry, type LocalSource, type LocalType, type Section } from "#lib/model-browser.js";
  import { modelBrowser as b } from "#lib/model-browser.svelte.js";
  import StateView from "#lib/components/app/state-view.svelte";
  import EntryRow from "./entry-row.svelte";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { ScrollArea } from "@airlock/ui/components/ui/scroll-area/index.js";
  import { Popover, PopoverContent, PopoverTrigger } from "@airlock/ui/components/ui/popover/index.js";
  import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@airlock/ui/components/ui/input-group/index.js";
  import { Shortcut } from "@airlock/ui/components/ui/shortcut/index.js";
  import { Select, SelectContent, SelectItem, SelectTrigger } from "@airlock/ui/components/ui/select/index.js";
  import { Skeleton } from "@airlock/ui/components/ui/skeleton/index.js";
  import { Spinner } from "@airlock/ui/components/ui/spinner/index.js";
  import { ToggleGroup, ToggleGroupItem } from "@airlock/ui/components/ui/toggle-group/index.js";

  // Decision (product): Hugging Face is contacted only when the person searches or picks it as
  // the source, never just because the page opened (the Privacy tab promises "when you search").
  let {
    sections,
    current,
    kinds,
    loading,
    onselect,
    onsearch,
  }: {
    sections: Section[];
    current: Entry | undefined;
    /** Cloud kinds present in the linked accounts, for the type picker. */
    kinds: ModelKind[];
    loading: boolean;
    onselect: (key: string) => void;
    /** Re-run the Hugging Face search after a filter change, when it applies. */
    onsearch: (debounce?: boolean) => void;
  } = $props();

  const local = $derived(b.tab === "local");
  const hfApplies = $derived(local && b.type !== "dictation");
  const hfShown = $derived(hfApplies && !b.downloadedOnly && (b.source === "hf" || explore.query.trim() !== ""));
  const count = $derived(sections.reduce((n, s) => n + s.entries.length, 0));
  let searchEl = $state<HTMLInputElement | null>(null);
  // Chips cover the common kinds; any other kind is picked in the popover and counts as a filter.
  const CLOUD_CHIPS: string[] = ["chat", "vision", "all"];
  const activeFilters = $derived(
    local ? Number(b.source !== "all") : Number(b.account !== "all") + Number(!CLOUD_CHIPS.includes(b.kind)),
  );
  const types = $derived([{ value: "all", label: "All types" }, ...kinds.map((k) => ({ value: k, label: kindLabel[k] }))]);

  const sorts: { value: ExploreSort; label: string }[] = [
    { value: "trendingScore", label: "Trending" },
    { value: "downloads", label: "Most downloaded" },
    { value: "likes", label: "Most liked" },
    { value: "lastModified", label: "Recently updated" },
  ];
  const sources: { value: LocalSource; label: string }[] = [
    { value: "all", label: "All" },
    { value: "picks", label: "Airlock picks" },
    { value: "hf", label: "Hugging Face" },
  ];
  const accounts = $derived([{ value: "all", label: "All accounts" }, ...connections.list.map((c) => ({ value: c.id, label: connections.name(c) }))]);

  const query = $derived(local ? explore.query : b.cloudQuery);
  function setQuery(v: string) {
    if (!local) {
      b.cloudQuery = v;
      return;
    }
    explore.query = v;
    onsearch(true);
  }

  // Arrow keys move between rows, the way a file list works.
  function onkeydown(e: KeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const rows = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>("[data-entry]")];
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    if (at === -1) return;
    e.preventDefault();
    const next = rows[Math.min(rows.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)))];
    next.focus();
    next.click();
  }

  async function importModel() {
    const path = await pickFile({ filters: [{ name: "GGUF model", extensions: ["gguf"] }] });
    if (typeof path === "string") await llm.importFile(path);
  }
</script>

{#snippet rowSkeletons(n: number)}
  <div class="flex flex-col gap-1" role="status" aria-label="Loading models">
    {#each Array.from({ length: n }, (_, i) => i) as i (i)}
      <div class="flex flex-col gap-1.5 px-3 py-2.5">
        <Skeleton class="h-4 w-40" />
        <Skeleton class="h-3 w-56 max-w-full" />
      </div>
    {/each}
  </div>
{/snippet}

<div class="flex flex-col gap-2 px-1 pb-3">
  <InputGroup>
    <InputGroupAddon><IconSearch size={16} /></InputGroupAddon>
    <InputGroupInput
      bind:ref={searchEl}
      type="search"
      aria-label={local ? "Search models" : "Search cloud models"}
      placeholder={local ? "Search models" : "Search cloud models"}
      value={query}
      oninput={(e: Event) => setQuery((e.currentTarget as HTMLInputElement).value)}
      onkeydown={(e: KeyboardEvent) => {
        if (e.key === "Escape" && query) {
          e.preventDefault();
          setQuery("");
        }
      }}
      class="[&::-webkit-search-cancel-button]:appearance-none"
    />
    <InputGroupAddon align="inline-end">
      {#if explore.searching && hfShown}<Spinner size="sm" label="Searching Hugging Face" />{/if}
      <span class={query || (explore.searching && hfShown) ? "hidden" : "contents"}><Shortcut shortcut="/" size="sm" ontrigger={() => searchEl?.focus()} /></span>
      <Popover>
        <PopoverTrigger>
          {#snippet child({ props })}
            <InputGroupButton {...props} size="icon-xs" class="relative" aria-label={activeFilters ? `Filters, ${activeFilters} on` : "Filters"} title="Filters">
              <IconAdjustmentsHorizontal size={16} />
              {#if activeFilters}<span aria-hidden="true" class="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-primary"></span>{/if}
            </InputGroupButton>
          {/snippet}
        </PopoverTrigger>
      <PopoverContent align="end" side="bottom" class="flex w-72 flex-col gap-4">
        {#if local}
          <div class="flex flex-col gap-2">
            <span class="text-xs font-medium text-muted-foreground">Show models from</span>
            <ToggleGroup
              variant="segmented"
              size="sm"
              label="Source"
              disabled={!hfApplies}
              value={b.source}
              onValueChange={(v) => {
                if (typeof v !== "string" || !v) return;
                b.source = v as LocalSource;
                b.selected = null;
                onsearch();
              }}
            >
              {#each sources as s (s.value)}<ToggleGroupItem value={s.value}>{s.label}</ToggleGroupItem>{/each}
            </ToggleGroup>
          </div>
          {#if hfApplies}
            <div class="flex flex-col gap-2">
              <span class="text-xs font-medium text-muted-foreground">Hugging Face order</span>
              <Select
                items={sorts}
                bind:value={
                  () => explore.sort,
                  (v) => {
                    explore.sort = v as ExploreSort;
                    onsearch();
                  }
                }
              >
                <SelectTrigger size="sm" class="w-full">
                  <span class="truncate">{sorts.find((s) => s.value === explore.sort)?.label}</span>
                </SelectTrigger>
                <SelectContent>
                  {#each sorts as s (s.value)}<SelectItem value={s.value}>{s.label}</SelectItem>{/each}
                </SelectContent>
              </Select>
            </div>
          {/if}
          <Button size="sm" variant="secondary" class="gap-1.5" onclick={importModel}><IconFileImport size={16} />Import a .gguf file</Button>
        {:else}
          <div class="flex flex-col gap-2">
            <span class="text-xs font-medium text-muted-foreground">Type</span>
            <Select items={types} bind:value={() => b.kind, (v) => ((b.kind = v as CloudKind), (b.selected = null))}>
              <SelectTrigger size="sm" class="w-full">
                <span class="truncate">{types.find((t) => t.value === b.kind)?.label ?? "All types"}</span>
              </SelectTrigger>
              <SelectContent>
                {#each types as t (t.value)}<SelectItem value={t.value}>{t.label}</SelectItem>{/each}
              </SelectContent>
            </Select>
          </div>
          {#if connections.list.length > 1}
            <div class="flex flex-col gap-2">
              <span class="text-xs font-medium text-muted-foreground">Account</span>
              <Select items={accounts} bind:value={() => b.account, (v) => ((b.account = v), (b.selected = null))}>
                <SelectTrigger size="sm" class="w-full">
                  <span class="truncate">{accounts.find((a) => a.value === b.account)?.label ?? "All accounts"}</span>
                </SelectTrigger>
                <SelectContent>
                  {#each accounts as a (a.value)}<SelectItem value={a.value}>{a.label}</SelectItem>{/each}
                </SelectContent>
              </Select>
            </div>
          {/if}
          <Button size="sm" variant="secondary" href="/settings?tab=connections">Manage accounts</Button>
        {/if}
      </PopoverContent>
      </Popover>
    </InputGroupAddon>
  </InputGroup>

  <!-- One row of chips that scrolls sideways, so the filters never grow into a block. -->
  <ScrollArea orientation="horizontal" scrollbar="hidden" maxHeight="none" class="-mx-1">
    <div class="flex w-max items-center gap-1.5 px-1">
      {#if local}
        <ToggleGroup
          variant="chip"
          size="sm"
          label="Model type"
          value={b.type}
          onValueChange={(v) => {
            if (typeof v !== "string" || !v) return;
            b.type = v as LocalType;
            b.selected = null;
            onsearch();
          }}
        >
          <ToggleGroupItem value="chat">Chat</ToggleGroupItem>
          <ToggleGroupItem value="vision">Vision</ToggleGroupItem>
          <ToggleGroupItem value="dictation">Dictation</ToggleGroupItem>
        </ToggleGroup>
        <span aria-hidden="true" class="mx-0.5 h-4 w-px bg-border"></span>
        <ToggleGroup
          variant="chip"
          size="sm"
          type="multiple"
          label="Downloaded only"
          value={b.downloadedOnly ? ["downloaded"] : []}
          onValueChange={(v) => {
            b.downloadedOnly = Array.isArray(v) && v.includes("downloaded");
            b.selected = null;
          }}
        >
          <ToggleGroupItem value="downloaded">Downloaded</ToggleGroupItem>
        </ToggleGroup>
      {:else}
        <ToggleGroup
          variant="chip"
          size="sm"
          label="Model type"
          value={CLOUD_CHIPS.includes(b.kind) ? b.kind : ""}
          onValueChange={(v) => {
            if (typeof v !== "string" || !v) return;
            b.kind = v as CloudKind;
            b.selected = null;
          }}
        >
          <ToggleGroupItem value="chat">Chat</ToggleGroupItem>
          <ToggleGroupItem value="vision">Vision</ToggleGroupItem>
          <ToggleGroupItem value="all">All types</ToggleGroupItem>
        </ToggleGroup>
      {/if}
    </div>
  </ScrollArea>

  <!-- Counts sit on each section header; screen readers still hear the total change. -->
  <p class="sr-only" aria-live="polite">{loading ? "" : count === 1 ? "1 result" : `${count} results`}</p>
</div>

<ScrollArea maxHeight="100%" scrollbar="hover" class="min-h-0 flex-1">
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="flex flex-col gap-4 px-1 pb-4" {onkeydown}>
  {#if loading}
    {@render rowSkeletons(6)}
  {:else}
    {#each sections as s (s.id)}
      {@const account = local ? undefined : connections.list.find((c) => c.id === s.id)}
      {@const brand = s.id === "hf" ? BRANDS.huggingface : account ? brandFor(account.provider) : undefined}
      <section class="flex flex-col gap-1" aria-label={s.title}>
        <h3 class="flex h-6 items-center gap-1.5 px-2.5 text-xs text-muted-foreground">
          {#if brand}<BrandLogo {brand} size={12} />{/if}
          {#if account}
            <span class="font-medium text-foreground/80">{connections.name(account)}</span>
            <span class="min-w-0 truncate">linked account</span>
          {:else}
            <span class="min-w-0 truncate font-medium">{s.title}</span>
          {/if}
          <span class="ms-auto tabular-nums">{s.entries.length}</span>
        </h3>
        {#each s.entries as e (e.key)}
          <EntryRow entry={e} selected={current?.key === e.key} onselect={() => onselect(e.key)} />
        {/each}
      </section>
    {/each}

    {#if local && hfShown}
      {#if explore.error}
        <StateView icon={IconAlertTriangle} tone="warning" size="sm" title="Could not reach Hugging Face" description={explore.error}>
          {#snippet actions()}<Button size="sm" variant="secondary" onclick={() => explore.search()}>Try again</Button>{/snippet}
        </StateView>
      {:else if explore.searching && explore.results.length === 0}
        <section class="flex flex-col gap-1">
          <h3 class="flex h-6 items-center gap-1.5 px-2.5 text-xs font-medium text-muted-foreground"><BrandLogo brand={BRANDS.huggingface} size={12} />Hugging Face</h3>
          {@render rowSkeletons(4)}
        </section>
      {/if}
    {:else if hfApplies && !b.downloadedOnly && b.source === "all"}
      <button
        type="button"
        class="mx-1 flex items-center gap-3 rounded-xl bg-foreground/[0.04] px-3 py-3 text-start text-sm outline-none transition-colors duration-150 hover:bg-foreground/[0.07] focus-visible:ring-2 focus-visible:ring-ring"
        onclick={() => {
          b.source = "hf";
          onsearch();
        }}
      >
        <BrandLogo brand={BRANDS.huggingface} size={20} />
        <span class="flex flex-col">
          <span class="font-medium">Browse Hugging Face</span>
          <span class="text-xs text-muted-foreground">Thousands more GGUF models. Check each license.</span>
        </span>
      </button>
    {/if}

    {#if count === 0 && !(hfShown && (explore.searching || explore.error))}
      {#if b.downloadedOnly}
        <StateView icon={IconFileImport} size="sm" title="Nothing downloaded yet" description="Pick a model to download, or import a .gguf file.">
          {#snippet actions()}<Button size="sm" variant="secondary" onclick={() => (b.downloadedOnly = false)}>Show all models</Button>{/snippet}
        </StateView>
      {:else if query}
        <StateView icon={IconSearch} size="sm" title="No models match" description="Try another name, or clear the search.">
          {#snippet actions()}<Button size="sm" variant="secondary" onclick={() => setQuery("")}>Clear search</Button>{/snippet}
        </StateView>
      {:else if !local && connections.list.length === 0}
        <div class="flex flex-col items-center gap-3 px-4 py-10 text-center">
          <span class="flex size-10 items-center justify-center rounded-xl bg-foreground/[0.06]"><BrandLogo brand={BRANDS.cloudflare} size={22} /></span>
          <div class="flex flex-col gap-1">
            <p class="text-sm font-medium">No cloud account linked</p>
            <p class="text-xs text-muted-foreground text-pretty">Link one in Settings to use its models here and in chat. Nothing leaves this computer until you do.</p>
          </div>
          <Button size="sm" href="/settings?tab=connections">Link an account</Button>
        </div>
      {:else if !local}
        <StateView icon={IconCloudPlus} size="sm" title="No models of this type" description="Your accounts list none. Try all types.">
          {#snippet actions()}<Button size="sm" variant="secondary" onclick={() => (b.kind = "all")}>Show all types</Button>{/snippet}
        </StateView>
      {/if}
    {/if}
  {/if}
</div>
</ScrollArea>
