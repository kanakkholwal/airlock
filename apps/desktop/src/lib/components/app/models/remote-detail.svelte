<script lang="ts">
  import IconCloud from "@tabler/icons-svelte-runes/icons/cloud";
  import IconShieldExclamation from "@tabler/icons-svelte-runes/icons/shield-exclamation";
  import { goto } from "$app/navigation";
  import type { Connection, RemoteModel } from "../../../../bindings";
  import { brandFor } from "#lib/brands.js";
  import { connections } from "#lib/connections.svelte.js";
  import { formatCount } from "#lib/hf-compat.js";
  import { llm } from "#lib/llm.svelte.js";
  import { kindLabel, remoteName } from "#lib/model-browser.js";
  import DetailHeader from "./detail-header.svelte";
  import FactList from "./fact-list.svelte";
  import SpecStrip from "./spec-strip.svelte";
  import { Badge } from "@airlock/ui/components/ui/badge/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";

  let { connection: c, model: m }: { connection: Connection; model: RemoteModel } = $props();

  const provider = $derived(connections.provider(c.provider)?.name ?? c.provider);
  const providerBrand = $derived(brandFor(c.provider));
  const chattable = $derived(m.kind === "chat" || m.kind === "vision");
  const inUse = $derived(llm.remote?.ref.connection_id === c.id && llm.remote.ref.model === m.id);

  function useInChat() {
    llm.useRemote(c.id, m);
    void goto("/");
  }
</script>

<DetailHeader title={remoteName(m)} provider={providerBrand} icon={IconCloud} copyText={m.id}>
  {#snippet byline()}
    <span class="truncate">{provider}, your linked account</span>
  {/snippet}
  {#snippet badges()}
    {#if inUse}<Badge size="sm" variant="success">In use in chat</Badge>{/if}
    {#if m.needs_paid}<Badge size="sm" variant="warning">Paid plan</Badge>{/if}
  {/snippet}
  {#snippet actions()}
    {#if chattable}
      <Button size="sm" variant={inUse ? "secondary" : "default"} onclick={useInChat}>{inUse ? "Open chat" : "Use in chat"}</Button>
    {/if}
  {/snippet}
</DetailHeader>

<SpecStrip
  specs={[
    { label: "Does", value: kindLabel[m.kind] },
    { label: "Reads up to", value: m.context_window ? `${formatCount(m.context_window)} tokens` : null },
    { label: "Tools", value: chattable ? (m.tools ? "Can search and act" : "Text only") : null },
    { label: "Plan", value: m.needs_paid ? "Paid" : "Free tier" },
  ]}
/>

<div class="flex flex-col gap-6 px-6 py-6">
  {#if m.description}<p class="max-w-prose text-sm text-pretty">{m.description}</p>{/if}
  {#if !chattable}
    <p class="max-w-prose text-sm text-muted-foreground text-pretty">Chat cannot use this model. Automations can, where a step needs {kindLabel[m.kind].toLowerCase()}.</p>
  {/if}
  <FactList facts={[{ label: "Model ID", value: m.id }, { label: "Task", value: m.task }]} />
  <p class="flex items-center gap-1.5 text-xs text-muted-foreground"><IconShieldExclamation size={14} />Your messages to it go to {provider}.</p>
</div>
