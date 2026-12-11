<script lang="ts">
  import { onMount } from "svelte";
  import IconChevronLeft from "@tabler/icons-svelte-runes/icons/chevron-left";
  import IconMessage from "@tabler/icons-svelte-runes/icons/message";
  import IconAlertTriangle from "@tabler/icons-svelte-runes/icons/alert-triangle";
  import IconFolders from "@tabler/icons-svelte-runes/icons/folders";
  import IconSearch from "@tabler/icons-svelte-runes/icons/search";
  import IconMicrophone from "@tabler/icons-svelte-runes/icons/microphone";
  import { inTauri } from "#lib/env.js";
  import { groupByRecency } from "#lib/chat-groups.js";
  import { library, type Kind } from "#lib/library.svelte.js";
  import StateView from "#lib/components/app/state-view.svelte";
  import { KINDS } from "#lib/components/app/library/kinds.js";
  import LibraryDetail from "#lib/components/app/library/library-detail.svelte";
  import LibraryRow from "#lib/components/app/library/library-row.svelte";
  import { Alert, AlertDescription } from "@airlock/ui/components/ui/alert/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { InputGroup, InputGroupAddon, InputGroupInput } from "@airlock/ui/components/ui/input-group/index.js";
  import { ScrollArea } from "@airlock/ui/components/ui/scroll-area/index.js";
  import { Skeleton } from "@airlock/ui/components/ui/skeleton/index.js";
  import { ToggleGroup, ToggleGroupItem } from "@airlock/ui/components/ui/toggle-group/index.js";

  // Decision (product): the library is the one place that shows everything Airlock keeps for you,
  // and where you decide what could ever leave this computer. Same list and pane as Models and
  // Settings: grouped by when, opened in place. Everything starts private.
  onMount(() => void library.init());

  let search = $state(library.query);
  let timer: ReturnType<typeof setTimeout> | undefined;
  function onSearch(value: string) {
    search = value;
    clearTimeout(timer);
    timer = setTimeout(() => void library.setQuery(value), 200);
  }

  const groups = $derived(groupByRecency(library.items.map((item) => ({ item, updated_at: item.created_ms }))));
  const picked = $derived(library.items.find((i) => i.id === library.selected));
  const current = $derived(picked ?? library.items[0]);
  const filtering = $derived(!!library.query || !!library.kind);
  const empty = $derived(library.loaded && library.items.length === 0 && !filtering);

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
</script>

<div class="@container flex h-full flex-col bg-(--sidebar)">
  <header class="flex h-12 shrink-0 items-center px-5">
    <h1 class="text-base font-semibold">Library</h1>
  </header>

  {#if !inTauri()}
    <div class="flex flex-1 items-center justify-center p-6">
      <StateView icon={IconFolders} title="Open the Airlock app to see your library" />
    </div>
  {:else if empty}
    <!-- Nothing to browse yet, so one centred invitation instead of two empty panes. -->
    <div class="mx-3 mb-3 flex flex-1 items-center justify-center rounded-2xl bg-background p-6 dark:bg-card">
      <StateView
        icon={IconFolders}
        size="lg"
        title="Nothing kept yet"
        description="Dictations, transcribed files and notes the assistant saves land here. Everything starts private."
      >
        {#snippet actions()}
          <Button href="/dictation" class="gap-1.5"><IconMicrophone size={16} />Dictate or transcribe</Button>
          <Button variant="secondary" href="/" class="gap-1.5"><IconMessage size={16} />Ask the assistant</Button>
        {/snippet}
      </StateView>
    </div>
  {:else}
    <div class="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-3 px-3 pb-3 @3xl:grid-cols-[minmax(18rem,22rem)_minmax(0,1fr)]">
      <aside class="min-h-0 flex-col pt-1 {picked ? 'hidden @3xl:flex' : 'flex'}" aria-label="Library items">
        <div class="flex flex-col gap-2 px-1 pb-3">
          <InputGroup>
            <InputGroupAddon><IconSearch size={16} /></InputGroupAddon>
            <InputGroupInput
              type="search"
              placeholder="Search the library"
              aria-label="Search the library"
              value={search}
              oninput={(e: Event) => onSearch((e.currentTarget as HTMLInputElement).value)}
              class="[&::-webkit-search-cancel-button]:appearance-none"
            />
          </InputGroup>
          <ScrollArea orientation="horizontal" scrollbar="hidden" maxHeight="none" class="-mx-1">
            <div class="flex w-max px-1">
              <ToggleGroup
                variant="chip"
                size="sm"
                label="Kind"
                value={library.kind || "all"}
                onValueChange={(v) => {
                  if (typeof v !== "string" || !v) return;
                  library.selected = null;
                  void library.setKind((v === "all" ? "" : v) as Kind);
                }}
              >
                <!-- "All" is the empty kind; a single-choice group reads "" as nothing pressed. -->
                {#each KINDS as k (k.value)}<ToggleGroupItem value={k.value || "all"}>{k.label}</ToggleGroupItem>{/each}
              </ToggleGroup>
            </div>
          </ScrollArea>
        </div>

        <ScrollArea maxHeight="100%" scrollbar="hover" class="min-h-0 flex-1">
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="flex flex-col gap-4 px-1 pb-4" {onkeydown}>
            {#if library.error}
              <Alert variant="destructive" dismissible><IconAlertTriangle size={18} /><AlertDescription>{library.error}</AlertDescription></Alert>
            {/if}
            {#if !library.loaded}
              <div class="flex flex-col gap-1" role="status" aria-label="Loading library">
                {#each [0, 1, 2, 3, 4] as i (i)}
                  <div class="flex gap-3 px-2.5 py-2.5">
                    <Skeleton class="size-8 rounded-lg" />
                    <div class="flex flex-1 flex-col gap-1.5"><Skeleton class="h-4 w-40" /><Skeleton class="h-3 w-full" /></div>
                  </div>
                {/each}
              </div>
            {:else if library.items.length === 0}
              <StateView icon={IconSearch} size="sm" title="Nothing matches" description="Try another word or kind.">
                {#snippet actions()}
                  <Button
                    size="sm"
                    variant="secondary"
                    onclick={() => {
                      onSearch("");
                      void library.setKind("");
                    }}>Show everything</Button
                  >
                {/snippet}
              </StateView>
            {:else}
              {#each groups as g (g.label)}
                <section class="flex flex-col gap-1" aria-label={g.label}>
                  <h3 class="flex h-6 items-center px-2.5 text-xs font-medium text-muted-foreground">
                    <span class="flex-1">{g.label}</span><span class="tabular-nums">{g.items.length}</span>
                  </h3>
                  {#each g.items as { item } (item.id)}
                    <LibraryRow {item} selected={current?.id === item.id} onselect={() => (library.selected = item.id)} />
                  {/each}
                </section>
              {/each}
            {/if}
          </div>
        </ScrollArea>
      </aside>

      <section class="min-h-0 flex-col overflow-hidden rounded-2xl bg-background dark:bg-card {picked ? 'flex' : 'hidden @3xl:flex'}" aria-label="Item">
        {#if picked}
          <Button size="sm" variant="ghost" class="ms-4 mt-4 w-fit gap-1 @3xl:hidden" onclick={() => (library.selected = null)}>
            <IconChevronLeft size={16} />All items
          </Button>
        {/if}
        {#if current}
          {#key current.id}
            <ScrollArea maxHeight="100%" scrollbar="hover" class="min-h-0 flex-1">
              <LibraryDetail item={current} />
            </ScrollArea>
          {/key}
        {:else if library.loaded}
          <div class="flex flex-1 items-center justify-center p-6">
            <StateView icon={IconFolders} title="Nothing to open" description="Change the search or kind on the left." />
          </div>
        {/if}
      </section>
    </div>
  {/if}
</div>
