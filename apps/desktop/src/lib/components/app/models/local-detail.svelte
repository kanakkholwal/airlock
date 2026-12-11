<script module lang="ts">
  import type { MemoryCheck } from "../../../../bindings";
  import type { SpeedRating } from "#lib/speed.js";

  // Kept per model for the session, so switching rows does not forget a check or a speed test.
  const memory = $state<Record<string, MemoryCheck | null>>({});
  const speed = $state<Record<string, { value: number; rating: SpeedRating } | "running" | "failed">>({});
</script>

<script lang="ts">
  import IconCpu2 from "@tabler/icons-svelte-runes/icons/cpu-2";
  import IconAlertTriangle from "@tabler/icons-svelte-runes/icons/alert-triangle";
  import IconLicense from "@tabler/icons-svelte-runes/icons/license";
  import IconFileText from "@tabler/icons-svelte-runes/icons/file-text";
  import IconTrash from "@tabler/icons-svelte-runes/icons/trash";
  import HuggingfaceIcon from "#lib/components/app/brand/huggingface-icon.svelte";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import type { ModelStatus } from "../../../../bindings";
  import { BRANDS } from "#lib/brands.js";
  import { explore } from "#lib/explore.svelte.js";
  import { formatBytes } from "#lib/format.js";
  import { formatCount } from "#lib/hf-compat.js";
  import { llm } from "#lib/llm.svelte.js";
  import { publisherOf } from "#lib/publisher.js";
  import { rateSpeed } from "#lib/speed.js";
  import ConfirmDialog from "#lib/components/app/confirm-dialog.svelte";
  import DownloadProgress from "#lib/components/app/download-progress.svelte";
  import SplitAction from "#lib/components/app/split-action.svelte";
  import PublisherLink from "#lib/components/app/publisher-link.svelte";
  import DetailHeader from "./detail-header.svelte";
  import FactList from "./fact-list.svelte";
  import ReadmeView from "./readme-view.svelte";
  import SpecStrip from "./spec-strip.svelte";
  import { Alert, AlertDescription } from "@airlock/ui/components/ui/alert/index.js";
  import { Badge } from "@airlock/ui/components/ui/badge/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { Spinner } from "@airlock/ui/components/ui/spinner/index.js";
  import { Tabs, TabsList, TabsTrigger } from "@airlock/ui/components/ui/tabs/index.js";

  let { model: m }: { model: ModelStatus } = $props();

  let tab = $state<"overview" | "readme">("overview");
  let checking = $state(false);
  let confirmDelete = $state(false);

  const dl = $derived(llm.downloads[m.id]);
  const check = $derived(memory[m.id]);
  const s = $derived(speed[m.id]);
  const engine = $derived(llm.engine);
  const isCurrent = $derived((engine.state === "ready" || engine.state === "loading") && engine.model === m.id);
  const ready = $derived(isCurrent && engine.state === "ready");
  const downloaded = $derived(m.file.state === "downloaded");
  const noEngine = $derived(llm.engines.length > 0 && !llm.engines.some((e) => e.installed));

  const rating = (n: number | null) => (n ? `${n} of 5` : null);

  async function load() {
    checking = true;
    const c = await llm.memory(m.id).finally(() => (checking = false));
    memory[m.id] = c;
    // Never attempt a load that cannot fit.
    if (c && !c.fits) return;
    await llm.start(m.id);
  }

  async function testSpeed() {
    const run = llm.speedRunner;
    if (!run) return;
    speed[m.id] = "running";
    try {
      const [r] = await run("chat");
      speed[m.id] = { value: r.value, rating: rateSpeed(r.value) };
    } catch {
      speed[m.id] = "failed";
    }
  }

  const menu = $derived([
    ...(m.repo ? [{ label: "Open on Hugging Face", icon: HuggingfaceIcon, onselect: () => void openUrl(`https://huggingface.co/${m.repo}`) }] : []),
    ...(m.license_url ? [{ label: "View license", icon: IconLicense, onselect: () => void openUrl(m.license_url!) }] : []),
    ...(downloaded ? [{ label: "Delete from disk", icon: IconTrash, onselect: () => (confirmDelete = true), destructive: true }] : []),
  ]);
</script>

<DetailHeader
  title={m.name}
  provider={m.repo ? BRANDS.huggingface : undefined}
  avatar={m.repo ? explore.avatar(publisherOf(m.repo), false) : null}
  icon={IconFileText}
  copyText={m.repo}
>
  {#snippet byline()}
    {#if m.repo}<PublisherLink name={publisherOf(m.repo)} />{:else}Imported from a file{/if}
  {/snippet}
  {#snippet badges()}
    {#if isCurrent}<Badge size="sm" variant={engine.state === "loading" ? "info" : "success"}>{engine.state === "loading" ? "Loading" : "Loaded"}</Badge>{/if}
    {#if downloaded && !isCurrent}<Badge size="sm" variant="secondary">Downloaded</Badge>{/if}
    {#if m.recommended}<Badge size="sm">Recommended</Badge>{/if}
    {#if m.vision}<Badge size="sm" variant="info">Reads images</Badge>{/if}
    {#if m.tags.includes("uncensored")}<Badge size="sm" variant="warning">Uncensored</Badge>{/if}
  {/snippet}
  {#snippet actions()}
    {#if dl}
      <Button size="sm" variant="secondary" onclick={() => llm.cancelDownload(m.id)}>Cancel</Button>
    {:else if downloaded && isCurrent}
      <SplitAction variant="secondary" items={menu} onclick={() => llm.stop()}>Unload</SplitAction>
    {:else if downloaded}
      <SplitAction items={menu} disabled={engine.state === "loading" || checking || noEngine} onclick={load}>
        {#if checking}<Spinner size="sm" label="Checking memory" />{/if}
        Load
      </SplitAction>
    {:else}
      <SplitAction items={menu} onclick={() => llm.download(m.id)}>
        {m.file.state === "partial" ? "Resume download" : `Download · ${formatBytes(m.size_bytes)}`}
      </SplitAction>
    {/if}
  {/snippet}
</DetailHeader>

<SpecStrip
  specs={[
    { label: "On disk", value: formatBytes(m.size_bytes) },
    { label: "Memory", value: m.needs_gb ? `About ${m.needs_gb} GB` : null, hint: "RAM plus GPU memory at your current settings" },
    { label: "Reads up to", value: m.max_context ? `${formatCount(m.max_context)} tokens` : null },
    {
      label: "Speed here",
      value: ready && s && s !== "running" && s !== "failed" ? `${s.value.toFixed(0)} tok/s` : s === "running" ? "Testing" : rating(m.speed),
      hint: ready ? "Measured on this computer" : "Catalog rating, 5 is fastest",
    },
  ]}
/>

<div class="flex flex-col gap-3 px-6 pt-4 empty:hidden">
  {#if dl}
    <DownloadProgress compact title="Download" downloaded={dl.downloaded} total={dl.total} bytesPerSecond={dl.bytesPerSecond} phase={dl.phase} />
  {:else if m.file.state === "partial"}
    <p class="text-xs text-muted-foreground tabular-nums">{formatBytes(m.file.downloaded)} of {formatBytes(m.size_bytes)} downloaded. Resume picks up where it stopped.</p>
  {/if}
  {#if downloaded && noEngine}
    <Alert variant="warning"><IconCpu2 size={18} />
      <AlertDescription>
        Models need an engine to run.
        <Button size="sm" variant="secondary" href="/settings?tab=engine" class="mt-2 w-fit">Install an engine</Button>
      </AlertDescription>
    </Alert>
  {/if}
  {#if downloaded && engine.state === "failed"}
    <Alert variant="destructive"><IconAlertTriangle size={18} />
      <AlertDescription>The engine stopped: {engine.reason} Load again, or pick another engine in Settings.</AlertDescription>
    </Alert>
  {/if}
  {#if check && !check.fits}
    <Alert variant="warning"><IconAlertTriangle size={18} />
      <AlertDescription>Needs {formatBytes(check.required_bytes)} of memory, {formatBytes(check.free_bytes)} free. Close other apps or pick a smaller model.</AlertDescription>
    </Alert>
  {/if}
</div>

{#if m.repo}
  <Tabs bind:value={tab} variant="underline" class="mt-5 px-6">
    <TabsList class="w-full">
      <TabsTrigger value="overview">Overview</TabsTrigger>
      <TabsTrigger value="readme">README</TabsTrigger>
    </TabsList>
  </Tabs>
{/if}

<div class="px-6 py-6">
  {#if tab === "readme" && m.repo}
    <ReadmeView repo={m.repo} />
  {:else}
    <div class="flex flex-col gap-6">
      {#if m.description}<p class="max-w-prose text-sm text-pretty">{m.description}</p>{/if}
      <FactList
        facts={[
          { label: "Smarts", value: rating(m.intelligence) },
          { label: "License", value: m.license },
          { label: "Source", value: m.repo ? `huggingface.co/${m.repo}` : "Imported file" },
        ]}
      />
      {#if ready}
        <div>
          <Button size="sm" variant="secondary" disabled={s === "running"} onclick={testSpeed}>
            {#if s === "running"}<Spinner size="sm" label="Testing speed" />{/if}
            {s && s !== "running" ? "Test speed again" : "Test speed on this computer"}
          </Button>
          {#if s === "failed"}<p class="mt-2 text-xs text-destructive">The speed test did not finish. Try again.</p>{/if}
        </div>
      {/if}
    </div>
  {/if}
</div>

<ConfirmDialog
  bind:open={confirmDelete}
  title={`Delete ${m.name}?`}
  description={`It frees ${formatBytes(m.size_bytes)} of disk. You can download it again later.`}
  onconfirm={() => llm.remove(m.id)}
/>
