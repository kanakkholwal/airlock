<script lang="ts">
  import IconMicrophone2 from "@tabler/icons-svelte-runes/icons/microphone-2";
  import IconTrash from "@tabler/icons-svelte-runes/icons/trash";
  import type { ModelInfo } from "../../../../bindings";
  import { formatBytes } from "#lib/format.js";
  import { languageName, languageSummary } from "#lib/languages.js";
  import { speech } from "#lib/speech.svelte.js";
  import ConfirmDialog from "#lib/components/app/confirm-dialog.svelte";
  import DownloadProgress from "#lib/components/app/download-progress.svelte";
  import ModelMenu from "#lib/components/app/model-menu.svelte";
  import SplitAction from "#lib/components/app/split-action.svelte";
  import DetailHeader from "./detail-header.svelte";
  import FactList from "./fact-list.svelte";
  import SpecStrip from "./spec-strip.svelte";
  import { Badge } from "@airlock/ui/components/ui/badge/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";

  let { model: m }: { model: ModelInfo } = $props();

  let confirmDelete = $state(false);
  const p = $derived(speech.progress[m.id]);
  const inUse = $derived(speech.current === m.id);
  const size = (mb: number) => formatBytes(mb * 1_048_576);
  const langs = $derived(m.supported_languages.length > 0 ? m.supported_languages : ["en"]);
  const shownLangs = $derived(langs.slice(0, 12).map(languageName).join(", ") + (langs.length > 12 ? ` and ${langs.length - 12} more` : ""));
</script>

<DetailHeader title={m.name} icon={IconMicrophone2}>
  {#snippet byline()}Dictation, runs on this computer{/snippet}
  {#snippet badges()}
    {#if inUse}<Badge size="sm" variant="success">In use</Badge>{/if}
    {#if m.is_recommended}<Badge size="sm">Recommended</Badge>{/if}
    {#if m.is_downloaded && !inUse}<Badge size="sm" variant="secondary">Downloaded</Badge>{/if}
  {/snippet}
  {#snippet actions()}
    {#if p || m.is_downloading}
      <Button size="sm" variant="secondary" onclick={() => speech.cancel(m.id)}>Cancel</Button>
    {:else if m.is_downloaded}
      {#if inUse}
        <ModelMenu items={[{ label: "Delete from disk", onselect: () => (confirmDelete = true) }]} />
      {:else}
        <SplitAction onclick={() => speech.use(m.id)} items={[{ label: "Delete from disk", icon: IconTrash, onselect: () => (confirmDelete = true), destructive: true }]}>Use for dictation</SplitAction>
      {/if}
    {:else}
      <Button size="sm" onclick={() => speech.download(m.id)}>{m.partial_size > 0 ? "Resume download" : "Download"}</Button>
    {/if}
  {/snippet}
</DetailHeader>

<SpecStrip
  specs={[
    { label: "On disk", value: size(m.size_mb) },
    { label: "Languages", value: languageSummary(langs) },
    { label: "Live transcript", value: m.supports_streaming ? "Yes" : "No", hint: "Words appear while you speak" },
    { label: "Translates", value: m.supports_translation ? "To English" : "No" },
  ]}
/>

<div class="flex flex-col gap-6 px-6 py-6">
  {#if p}
    <DownloadProgress compact title={m.name} downloaded={p.downloaded} total={p.total} bytesPerSecond={p.bytesPerSecond ?? 0} />
  {/if}
  {#if m.description}<p class="max-w-prose text-sm text-pretty">{m.description}</p>{/if}
  <FactList
    facts={[
      { label: "Languages", value: shownLangs },
      { label: "Picks the language", value: m.supports_language_detection ? "Yes" : "No" },
    ]}
  />
</div>

<ConfirmDialog
  bind:open={confirmDelete}
  title={`Delete ${m.name}?`}
  description={`It frees ${size(m.size_mb)} of disk. You can download it again later.`}
  onconfirm={() => speech.remove(m.id)}
/>
