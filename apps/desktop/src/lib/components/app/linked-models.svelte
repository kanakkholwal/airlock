<script lang="ts">
  import { onMount } from "svelte";
  import { CloudIcon, DangerTriangleIcon } from "@solar-icons/svelte/linear";
  import type { ModelKind, RemoteModel } from "../../../bindings";
  import { connections } from "#lib/connections.svelte.js";
  import SettingRow from "#lib/components/app/setting-row.svelte";
  import SettingsGroup from "#lib/components/app/settings-group.svelte";
  import SettingsSkeleton from "#lib/components/app/settings-skeleton.svelte";
  import StateView from "#lib/components/app/state-view.svelte";
  import { Badge } from "@airlock/ui/components/ui/badge/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";

  // Decision (product): a linked account is one more source in the model store. Its models are
  // grouped by what they do, in the same order everywhere, so chat models come first and the
  // ones the app cannot use yet (Other) come last.
  let { connectionId }: { connectionId: string } = $props();

  const KINDS: { kind: ModelKind; title: string; description: string }[] = [
    { kind: "chat", title: "Chat", description: "Pick these in the chat composer." },
    { kind: "vision", title: "Vision", description: "Describe and read images." },
    { kind: "speech", title: "Speech", description: "Turn text into a voice." },
    { kind: "transcription", title: "Transcription", description: "Turn speech into text." },
    { kind: "image", title: "Images", description: "Make pictures from a prompt." },
    { kind: "embedding", title: "Embeddings", description: "Search by meaning." },
    { kind: "translation", title: "Translation", description: "Translate text." },
    { kind: "other", title: "Other", description: "Not used by Airlock yet." },
  ];

  const connection = $derived(connections.list.find((c) => c.id === connectionId));
  const models = $derived(connections.models[connectionId]);
  const groups = $derived(
    KINDS.map((k) => ({ ...k, items: (models ?? []).filter((m) => m.kind === k.kind) })).filter((g) => g.items.length > 0),
  );

  const shortName = (m: RemoteModel) => m.id.split("/").pop() ?? m.id;

  onMount(() => {
    if (!connections.models[connectionId]) void connections.loadModels(connectionId);
  });
</script>

{#if !connection}
  <StateView icon={CloudIcon} title="This account is not linked" description="Link it again in Settings, Connections." />
{:else if !models && connections.busy === connectionId}
  <SettingsSkeleton groups={2} rows={4} />
{:else if !models}
  <StateView icon={DangerTriangleIcon} tone="warning" title="Models could not be listed" description={connections.error ?? undefined}>
    {#snippet actions()}
      <Button size="sm" onclick={() => connections.loadModels(connectionId)}>Try again</Button>
    {/snippet}
  </StateView>
{:else if groups.length === 0}
  <StateView icon={CloudIcon} title="No models on this account" description="Workers AI lists none for this account." />
{:else}
  {#each groups as g (g.kind)}
    <SettingsGroup id={`kind-${g.kind}`} title={`${g.title} (${g.items.length})`} description={g.description}>
      {#each g.items as m (m.id)}
        <SettingRow title={shortName(m)} description={m.description || (g.kind === "other" ? m.task : undefined)}>
          <div class="flex items-center gap-1">
            {#if m.tools}<Badge size="sm" variant="info">Uses tools</Badge>{/if}
            {#if m.context_window}<Badge size="sm" variant="secondary">{Math.round(m.context_window / 1000)}K</Badge>{/if}
            {#if m.needs_paid}<Badge size="sm" variant="warning">Paid plan</Badge>{/if}
          </div>
        </SettingRow>
      {/each}
    </SettingsGroup>
  {/each}
{/if}
