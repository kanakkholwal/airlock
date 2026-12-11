<script lang="ts">
  import IconAlertTriangle from "@tabler/icons-svelte-runes/icons/alert-triangle";
  import IconStack2 from "@tabler/icons-svelte-runes/icons/stack-2";
  import HuggingfaceIcon from "#lib/components/app/brand/huggingface-icon.svelte";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { toast } from "svelte-sonner";
  import type { HfModel } from "../../../../bindings";
  import { explore } from "#lib/explore.svelte.js";
  import { formatBytes } from "#lib/format.js";
  import { engineSupport, fitFor, formatCount, formatParams, memoryNeeded, quantOf, suggestFile, type Fit } from "#lib/hf-compat.js";
  import { modelBrowser } from "#lib/model-browser.svelte.js";
  import { hfUrl, modelNameOf, publisherOf } from "#lib/publisher.js";
  import { BRANDS } from "#lib/brands.js";
  import SplitAction from "#lib/components/app/split-action.svelte";
  import HfStats from "#lib/components/app/hf-stats.svelte";
  import PublisherLink from "#lib/components/app/publisher-link.svelte";
  import DetailHeader from "./detail-header.svelte";
  import FactList from "./fact-list.svelte";
  import ReadmeView from "./readme-view.svelte";
  import SpecStrip from "./spec-strip.svelte";
  import { HoverMarquee } from "@airlock/ui/components/text/hover-marquee/index.js";
  import { Alert, AlertDescription } from "@airlock/ui/components/ui/alert/index.js";
  import { Badge } from "@airlock/ui/components/ui/badge/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { Progress } from "@airlock/ui/components/ui/progress/index.js";
  import { Skeleton } from "@airlock/ui/components/ui/skeleton/index.js";
  import { Tabs, TabsList, TabsTrigger } from "@airlock/ui/components/ui/tabs/index.js";

  // Decision (product): README first, as on Hugging Face, but the header already carries a
  // Download for the file that fits this computer best, so most people never open Files.
  let { model: m }: { model: HfModel } = $props();

  $effect(() => void explore.open(m));

  let tab = $state<"readme" | "files">("readme");
  let picked = $state<string | null>(null);

  const repo = $derived(explore.selected?.model.id === m.id ? explore.selected : null);
  const loading = $derived(!repo || explore.loadingRepo);
  const free = $derived(explore.memory?.usable_bytes ?? 0);
  const files = $derived((repo?.files ?? []).filter((f) => !f.projector));
  const projectors = $derived((repo?.files ?? []).filter((f) => f.projector));
  const file = $derived(files.find((f) => f.name === picked) ?? suggestFile(files, free) ?? null);
  // A vision model needs its projector; the smallest one is enough and is fetched with it.
  const projector = $derived(m.vision && projectors.length > 0 ? projectors[0] : null);
  const total = $derived((file?.size_bytes ?? 0) + (projector?.size_bytes ?? 0));
  const fit = $derived(file ? fitFor(file.size_bytes, free) : null);
  const params = $derived(formatParams(m.parameters));
  const support = $derived(engineSupport(m.architecture));
  const dl = $derived(explore.download?.repo === m.id ? explore.download : null);
  const busyElsewhere = $derived(explore.download !== null && !dl);

  const fitLabel: Record<Fit, { text: string; variant: "success" | "warning" | "destructive" }> = {
    fits: { text: "Fits", variant: "success" },
    tight: { text: "Tight fit", variant: "warning" },
    "too-big": { text: "Too big", variant: "destructive" },
  };
  const fitNote: Record<Fit, string> = {
    fits: "Should load comfortably.",
    tight: "May load, but other apps could slow down.",
    "too-big": "Not enough free memory. Pick a smaller file.",
  };

  async function get() {
    if (!file) return;
    if (await explore.fetch(m.id, file, projector)) {
      toast(`${modelNameOf(m.id)} downloaded`, {
        action: { label: "Open", onClick: () => openImported(file.name) },
      });
    }
  }

  function openImported(fileName: string) {
    modelBrowser.source = "all";
    modelBrowser.downloadedOnly = true;
    modelBrowser.selected = `local:import:${fileName.split("/").pop()}`;
  }
</script>

<DetailHeader title={modelNameOf(m.id)} provider={BRANDS.huggingface} avatar={explore.avatar(publisherOf(m.id), true)} copyText={m.id}>
  {#snippet byline()}
    <PublisherLink name={publisherOf(m.id)} />
    <span aria-hidden="true">·</span>
    <HfStats downloads={m.downloads} likes={m.likes} updated={m.last_modified} />
  {/snippet}
  {#snippet badges()}
    <Badge size="sm" variant={support === "likely" ? "success" : "warning"} title={support === "likely" ? "Airlock’s engine knows this architecture" : "Airlock’s engine may not run this architecture"}>
      {support === "likely" ? "Should run" : "Unverified"}
    </Badge>
    {#if m.vision}<Badge size="sm" variant="info">Reads images</Badge>{/if}
  {/snippet}
  {#snippet actions()}
    {#if dl && file}
      <Button size="sm" variant="secondary" onclick={() => explore.cancel(m.id, file)}>Cancel</Button>
    {:else}
      <SplitAction
        disabled={!file || loading || busyElsewhere}
        onclick={get}
        items={[
          { label: "Choose another file", icon: IconStack2, onselect: () => (tab = "files"), disabled: files.length < 2 },
          { label: "Open on Hugging Face", icon: HuggingfaceIcon, onselect: () => void openUrl(hfUrl(m.id)) },
        ]}
      >
        {busyElsewhere ? "Another download is running" : file ? `Download · ${formatBytes(total)}` : "Download"}
      </SplitAction>
    {/if}
  {/snippet}
</DetailHeader>

{#snippet fitBadge()}
  {#if fit}<Badge size="sm" variant={fitLabel[fit].variant}>{fitLabel[fit].text}</Badge>{/if}
{/snippet}
<SpecStrip
  specs={[
    { label: "Size", value: params },
    { label: "File", value: file ? `${quantOf(file.name) ?? "GGUF"}, ${formatBytes(file.size_bytes)}` : loading ? "Checking" : null, hint: "Change it in Files" },
    { label: "Memory", value: file ? `About ${formatBytes(memoryNeeded(file.size_bytes))}` : null, hint: `${formatBytes(free)} free now`, extra: fitBadge },
    { label: "Reads up to", value: m.context_length ? `${formatCount(m.context_length)} tokens` : null },
  ]}
/>

<div class="flex flex-col gap-3 px-6 pt-4 empty:hidden">
  {#if dl}
    <Progress
      value={dl.total > 0 ? (dl.downloaded / dl.total) * 100 : 0}
      indeterminate={dl.phase === "verifying" || dl.total === 0}
      helper={dl.phase === "verifying" ? "Verifying" : `${formatBytes(dl.downloaded)} of ${formatBytes(dl.total)} · ${formatBytes(dl.bytesPerSecond)}/s`}
    />
  {:else if fit && fit !== "fits" && !loading}
    <p class="text-xs text-muted-foreground">{fitNote[fit]} {formatBytes(free)} free now.</p>
  {/if}
  {#if explore.downloadError && !dl}
    <Alert variant="destructive"><IconAlertTriangle size={18} /><AlertDescription>{explore.downloadError}</AlertDescription></Alert>
  {/if}
</div>

<Tabs bind:value={tab} variant="underline" class="mt-5 px-6">
  <TabsList class="w-full">
    <TabsTrigger value="readme">README</TabsTrigger>
    <TabsTrigger value="files">Files{files.length ? ` (${files.length})` : ""}</TabsTrigger>
  </TabsList>
</Tabs>

<div class="px-6 py-6">
  {#if tab === "readme"}
    <ReadmeView repo={m.id} />
  {:else if loading}
    <div class="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3" role="status" aria-label="Loading files">
      {#each [0, 1, 2, 3, 4, 5] as i (i)}<Skeleton class="h-28 rounded-xl" />{/each}
    </div>
  {:else if explore.repoError}
    <Alert variant="destructive"><IconAlertTriangle size={18} />
      <AlertDescription>
        {explore.repoError}
        <Button size="sm" variant="secondary" class="mt-2 w-fit" onclick={() => explore.open(m)}>Try again</Button>
      </AlertDescription>
    </Alert>
  {:else if files.length === 0}
    <Alert variant="warning"><IconAlertTriangle size={18} /><AlertDescription>No single-file GGUF to download in this repo.</AlertDescription></Alert>
  {:else}
    <div class="flex flex-col gap-4">
      <p class="text-sm text-muted-foreground text-pretty">Smaller files are faster and use less memory. Larger ones answer better.</p>
      <div class="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3" role="radiogroup" aria-label="Model file">
        {#each files as f (f.name)}
          {@const ft = fitLabel[fitFor(f.size_bytes, free)]}
          <button
            type="button"
            role="radio"
            aria-checked={file?.name === f.name}
            disabled={explore.download !== null}
            onclick={() => (picked = f.name)}
            class="group flex min-w-0 flex-col gap-3 rounded-xl bg-muted/70 p-4 text-start outline-none transition-[background-color,box-shadow] duration-150 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-checked:bg-primary/8 aria-checked:ring-1 aria-checked:ring-primary/50 disabled:opacity-60"
          >
            <span class="flex items-center justify-between gap-2">
              <span class="truncate text-sm font-semibold">{quantOf(f.name) ?? "File"}</span>
              <span aria-hidden="true" class="flex size-4 shrink-0 items-center justify-center rounded-full border border-border transition-colors group-aria-checked:border-primary group-aria-checked:bg-primary">
                <span class="size-1.5 rounded-full bg-primary-foreground opacity-0 transition-opacity group-aria-checked:opacity-100"></span>
              </span>
            </span>
            <span class="text-xl leading-none font-semibold tabular-nums">{formatBytes(f.size_bytes)}</span>
            <Badge size="sm" variant={ft.variant} class="w-fit">{ft.text}</Badge>
            <HoverMarquee text={f.name} class="block text-xs text-muted-foreground" />
          </button>
        {/each}
      </div>
      {#if projector}
        <p class="text-xs text-muted-foreground">Includes the vision projector ({formatBytes(projector.size_bytes)}).</p>
      {:else if m.vision}
        <Alert variant="warning"><IconAlertTriangle size={18} /><AlertDescription>No projector file, so it will read text only.</AlertDescription></Alert>
      {/if}
      <FactList
        facts={[
          { label: "Architecture", value: m.architecture },
          { label: "License", value: m.license ? `${m.license}. Check it before you use the model.` : "Not stated. Check on Hugging Face." },
        ]}
      />
    </div>
  {/if}
</div>
