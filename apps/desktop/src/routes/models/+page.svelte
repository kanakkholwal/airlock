<script lang="ts">
  import IconChevronLeft from "@tabler/icons-svelte-runes/icons/chevron-left";
  import IconBox from "@tabler/icons-svelte-runes/icons/box";
  import IconDeviceDesktop from "@tabler/icons-svelte-runes/icons/device-desktop";
  import { onMount } from "svelte";
  import { afterNavigate } from "$app/navigation";
  import { connections } from "#lib/connections.svelte.js";
  import { inTauri } from "#lib/env.js";
  import { explore, type ExploreTask } from "#lib/explore.svelte.js";
  import { llm } from "#lib/llm.svelte.js";
  import { cloudKinds, cloudSections, localSections, type BrowseTab } from "#lib/model-browser.js";
  import { modelBrowser as b } from "#lib/model-browser.svelte.js";
  import { speech } from "#lib/speech.svelte.js";
  import StateView from "#lib/components/app/state-view.svelte";
  import BrowseList from "#lib/components/app/models/browse-list.svelte";
  import ModelDetail from "#lib/components/app/models/model-detail.svelte";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { ScrollArea } from "@airlock/ui/components/ui/scroll-area/index.js";
  import { Tabs, TabsList, TabsTrigger } from "@airlock/ui/components/ui/tabs/index.js";

  // Decision (product): one browser for every model. People come here to get a model or switch
  // to one, usually straight from chat or dictation, so the list (what is on disk first) and the
  // facts that decide a download sit side by side. Local and Cloud are the two tabs because the
  // real choice is "runs here" or "runs on an account". Engines live in Settings: picking one is
  // a one-time machine decision, not part of choosing a model.
  afterNavigate(({ to }) => {
    if (to) b.applyParams(to.url.searchParams);
  });
  onMount(() => {
    if (!connections.loaded) void connections.load();
    search();
  });

  const hfShown = $derived(
    b.tab === "local" && b.type !== "dictation" && !b.downloadedOnly && (b.source === "hf" || explore.query.trim() !== ""),
  );

  function search(debounce = false) {
    if (!hfShown || !inTauri()) return;
    explore.task = b.type as ExploreTask;
    if (debounce) explore.schedule();
    else void explore.search();
  }

  // A linked account lists its models once per session, when the Cloud tab first needs them.
  $effect(() => {
    if (b.tab !== "cloud") return;
    for (const c of connections.list) {
      if (!connections.models[c.id] && connections.busy !== c.id) void connections.loadModels(c.id);
    }
  });

  const sections = $derived(
    b.tab === "local"
      ? localSections({
          type: b.type,
          source: b.source,
          query: explore.query,
          downloadedOnly: b.downloadedOnly,
          models: llm.models,
          speech: speech.models,
          hf: explore.results,
          hfShown,
        })
      : cloudSections({
          kind: b.kind,
          account: b.account,
          query: b.cloudQuery,
          connections: connections.list,
          models: connections.modelsForPickers,
        }),
  );
  const entries = $derived(sections.flatMap((s) => s.entries));
  const picked = $derived(entries.find((e) => e.key === b.selected));
  // Wide windows always show a model, so the first row stands in until one is picked.
  const current = $derived(picked ?? entries[0]);
  const loading = $derived(
    inTauri() &&
      (b.tab === "local"
        ? !llm.loaded
        : !connections.loaded || connections.list.some((c) => !connections.models[c.id] && connections.busy === c.id)),
  );

  function setTab(v: string) {
    b.tab = v as BrowseTab;
    b.selected = null;
    search();
  }
</script>

<div class="@container flex h-full flex-col bg-(--sidebar)">
  <header class="flex h-12 shrink-0 items-center gap-4 px-5">
    <h1 class="text-base font-semibold">Models</h1>
    <Tabs bind:value={() => b.tab, setTab} variant="segment" size="sm">
      <!-- On the sidebar canvas the default pill (page colour) is darker than its track in dark mode. -->
      <TabsList class="dark:[&_[data-slot=tabs-indicator]]:bg-muted">
        <TabsTrigger value="local">Local</TabsTrigger>
        <TabsTrigger value="cloud">Cloud</TabsTrigger>
      </TabsList>
    </Tabs>
  </header>

  {#if !inTauri()}
    <div class="flex flex-1 items-center justify-center p-6">
      <StateView icon={IconDeviceDesktop} title="Open the Airlock app to manage models" variant="card" />
    </div>
  {:else}
    <div class="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-3 px-3 pb-3 @3xl:grid-cols-[minmax(18rem,22rem)_minmax(0,1fr)]">
      <aside class="min-h-0 flex-col pt-1 {picked ? 'hidden @3xl:flex' : 'flex'}" aria-label="Models">
        <BrowseList
          {sections}
          {current}
          kinds={cloudKinds(connections.models)}
          {loading}
          onselect={(key) => (b.selected = key)}
          onsearch={search}
        />
      </aside>

      <section class="min-h-0 flex-col overflow-hidden rounded-2xl bg-background dark:bg-card {picked ? 'flex' : 'hidden @3xl:flex'}" aria-label="Model details">
        {#if picked}
          <Button size="sm" variant="ghost" class="ms-4 mt-4 w-fit gap-1 @3xl:hidden" onclick={() => (b.selected = null)}>
            <IconChevronLeft size={16} />All models
          </Button>
        {/if}
        {#if current}
          <!-- Keyed so a newly opened model starts at the top, not at the last one's scroll. -->
          {#key current.key}
            <ScrollArea maxHeight="100%" scrollbar="hover" class="min-h-0 flex-1">
              <ModelDetail entry={current} />
            </ScrollArea>
          {/key}
        {:else if !loading}
          <div class="flex flex-1 items-center justify-center p-6">
            <StateView icon={IconBox} title="Nothing to show" description="Change the filters on the left to see models." />
          </div>
        {/if}
      </section>
    </div>
  {/if}
</div>
