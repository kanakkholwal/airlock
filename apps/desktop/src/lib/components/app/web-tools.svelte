<script lang="ts">
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { onMount } from "svelte";
  import { ArrowRightUpIcon, DangerTriangleIcon, GlobalIcon, KeyMinimalisticIcon, MagnifierIcon, TrashBin2Icon, DocumentTextIcon } from "@solar-icons/svelte/linear";
  import type { ProviderInfo } from "../../../bindings";
  import { brandFor } from "#lib/brands.js";
  import { web } from "#lib/web.svelte.js";
  import BrandMark from "#lib/components/app/brand/brand-mark.svelte";
  import SettingsSkeleton from "#lib/components/app/settings-skeleton.svelte";
  import SplitAction from "#lib/components/app/split-action.svelte";
  import { Alert, AlertDescription } from "@airlock/ui/components/ui/alert/index.js";
  import { Badge } from "@airlock/ui/components/ui/badge/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { InputGroup, InputGroupAddon, InputGroupInput } from "@airlock/ui/components/ui/input-group/index.js";

  // Decision (product): every web tool in one list with what it does, whether it is ready and
  // whether the assistant uses it. Firecrawl Local is built in and the default; the rest are
  // opt-in with the person's own key, which Rust keeps in the system key store.
  onMount(() => void web.load());

  let open = $state<string | null>(null);
  let draft = $state("");

  const status = $derived(web.status);
  const ready = (p: ProviderInfo) => p.local || p.keyless || p.has_key;
  const usedFor = (p: ProviderInfo, kind: "search" | "read") => {
    const v = status?.settings[kind];
    if (kind === "search") return v === p.id || ((v === "auto" || v === "firecrawl-local") && web.autoSearch?.id === p.id);
    return v === p.id || (v === "auto" && p.local);
  };
  function line(p: ProviderInfo) {
    if (p.local) return status?.local_running ? "Built in, running now" : "Built in, starts when needed";
    if (p.has_key) return "Key saved";
    return p.keyless ? "Works without a key" : "Needs a key";
  }
  function editKey(p: ProviderInfo) {
    draft = "";
    open = open === p.id ? null : p.id;
  }
  async function save(p: ProviderInfo) {
    await web.setKey(p.id, draft);
    draft = "";
    open = null;
  }
  const choose = (p: ProviderInfo, kind: "search" | "read") => web.choose({ [kind]: kind === "read" && p.local ? "auto" : p.id });
</script>

{#if !status}
  <SettingsSkeleton groups={1} rows={4} />
{:else}
  {#if web.error}
    <Alert variant="destructive" dismissible><DangerTriangleIcon size={18} /><AlertDescription>{web.error}</AlertDescription></Alert>
  {/if}
  {#if !web.autoSearch && status.settings.search === "auto"}
    <p class="flex items-center gap-2 rounded-xl bg-warning/10 px-3.5 py-2.5 text-sm text-warning-strong">
      <MagnifierIcon size={16} class="shrink-0" />The assistant cannot search the web yet. Add a key for Firecrawl or another search tool below.
    </p>
  {/if}
  <ul class="divide-y divide-border overflow-hidden rounded-2xl bg-muted/60 dark:bg-muted/40">
    {#each status.providers as p (p.id)}
      {@const search = p.can_search && !usedFor(p, "search")}
      {@const read = p.can_read && !usedFor(p, "read")}
      <li class="flex flex-col gap-3 px-4 py-3.5">
        <div class="flex items-center gap-3.5">
          <span class="rounded-xl bg-background p-0.5 shadow-surface"><BrandMark brand={brandFor(p.id)} icon={GlobalIcon} /></span>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span class="text-sm font-semibold">{p.name}</span>
              {#if usedFor(p, "search")}<Badge size="sm" variant="success">Searches</Badge>{/if}
              {#if usedFor(p, "read")}<Badge size="sm" variant="success">Reads pages</Badge>{/if}
            </div>
            <p class="text-xs text-muted-foreground text-pretty">
              {line(p)}. {p.can_search && p.can_read ? "Search and page reading" : p.can_search ? "Search only" : "Page reading only"}.
            </p>
          </div>
          {#if !ready(p)}
            <Button size="sm" variant="secondary" class="gap-1.5" onclick={() => editKey(p)}><KeyMinimalisticIcon size={16} />Add key</Button>
          {:else if search || read}
            <SplitAction
              variant="secondary"
              onclick={() => choose(p, search ? "search" : "read")}
              menuLabel={`More for ${p.name}`}
              items={[
                ...(search && read ? [{ label: "Use for reading pages", icon: DocumentTextIcon, onselect: () => choose(p, "read") }] : []),
                ...(!p.local ? [{ label: p.has_key ? "Replace key" : "Add a key", icon: KeyMinimalisticIcon, onselect: () => editKey(p) }] : []),
                ...(p.has_key ? [{ label: "Remove key", icon: TrashBin2Icon, destructive: true, onselect: () => web.setKey(p.id, "") }] : []),
              ]}
            >
              {#if search}<MagnifierIcon size={16} />Use for search{:else}<DocumentTextIcon size={16} />Use for reading{/if}
            </SplitAction>
          {:else if p.has_key}
            <Button size="sm" variant="ghost" onclick={() => editKey(p)}>Replace key</Button>
          {/if}
        </div>

        {#if open === p.id}
          <div class="flex flex-col gap-2 ps-[3.375rem]">
            <div class="flex items-center gap-2">
              <InputGroup class="flex-1">
                <InputGroupInput type="password" placeholder={`${p.name} API key`} aria-label={`${p.name} API key`} autocomplete="off" bind:value={draft} />
                <InputGroupAddon align="inline-end"><KeyMinimalisticIcon size={16} /></InputGroupAddon>
              </InputGroup>
              <Button size="sm" disabled={!draft.trim()} onclick={() => save(p)}>Save</Button>
              <Button size="sm" variant="ghost" onclick={() => (open = null)}>Cancel</Button>
            </div>
            <p class="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              {p.note}
              <button
                type="button"
                class="inline-flex items-center gap-1 rounded text-primary hover:underline hover:underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                onclick={() => openUrl(p.signup)}
              >Get a key <ArrowRightUpIcon size={12} /></button>
            </p>
          </div>
        {/if}
      </li>
    {/each}
  </ul>
{/if}
