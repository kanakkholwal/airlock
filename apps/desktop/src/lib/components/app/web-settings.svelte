<script lang="ts">
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { onMount } from "svelte";
  import { DangerTriangleIcon, GlobalIcon, KeyMinimalisticIcon, MagnifierIcon } from "@solar-icons/svelte/linear";
  import { connections } from "#lib/connections.svelte.js";
  import { web } from "#lib/web.svelte.js";
  import SettingRow from "#lib/components/app/setting-row.svelte";
  import SettingsGroup from "#lib/components/app/settings-group.svelte";
  import SettingsSkeleton from "#lib/components/app/settings-skeleton.svelte";
  import { Alert, AlertDescription } from "@airlock/ui/components/ui/alert/index.js";
  import { Badge } from "@airlock/ui/components/ui/badge/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { CopyButton } from "@airlock/ui/components/ui/copy-button/index.js";
  import { Input } from "@airlock/ui/components/ui/input/index.js";
  import { Select, SelectContent, SelectItem, SelectTrigger } from "@airlock/ui/components/ui/select/index.js";

  // Decision (product): Firecrawl Local is the default, so pages are read on this computer and
  // only search queries leave it. Other providers are opt-in and need the person's own key.
  const INSTALL = "cargo install firecrawl-local";

  onMount(() => {
    void web.load();
    void connections.load();
  });

  let drafts = $state<Record<string, string>>({});

  const status = $derived(web.status);
  const ready = (p: { keyless: boolean; has_key: boolean; local: boolean }) => p.local || p.keyless || p.has_key;
  const label = (p: { name: string; keyless: boolean; has_key: boolean; local: boolean }) => (ready(p) ? p.name : `${p.name} (needs a key)`);

  const searchOptions = $derived(
    status
      ? [
          { value: "auto", label: "Firecrawl Local" },
          ...status.providers.filter((p) => p.can_search && !p.local).map((p) => ({ value: p.id, label: label(p) })),
        ]
      : [],
  );
  const readOptions = $derived(
    status
      ? [
          { value: "auto", label: "Firecrawl Local" },
          ...connections.list.filter((c) => c.provider === "cloudflare").map((c) => ({ value: `connection:${c.id}`, label: `${c.label} (Cloudflare)` })),
          ...status.providers.filter((p) => p.can_read && !p.local).map((p) => ({ value: p.id, label: label(p) })),
        ]
      : [],
  );
  const keyed = $derived(status ? status.providers.filter((p) => !p.local) : []);
  const labelOf = (options: { value: string; label: string }[], value: string) => options.find((o) => o.value === value)?.label ?? value;
</script>

<SettingsGroup id="web" icon={GlobalIcon} title="Web" description="How the assistant searches the web and reads pages.">
  {#if !status}
    <SettingsSkeleton groups={1} rows={3} />
  {:else}
    {#if web.error}
      <Alert variant="destructive" dismissible><DangerTriangleIcon size={18} /><AlertDescription>{web.error}</AlertDescription></Alert>
    {/if}
    <SettingRow
      icon={GlobalIcon}
      title="Firecrawl Local"
      description={status.local_path
        ? `Installed at ${status.local_path}. Pages are read on this computer; searches go to Firecrawl (1,000 free a month).`
        : "Not installed. It reads pages on this computer; install it with the command, then reopen this page."}
    >
      {#if status.local_path}
        <Badge size="sm" variant="secondary">{status.local_running ? "Running" : "Ready"}</Badge>
      {:else}
        <CopyButton text={INSTALL} label={INSTALL} />
      {/if}
    </SettingRow>
    <SettingRow icon={MagnifierIcon} title="Search with" description="Where web searches go.">
      <Select items={searchOptions} bind:value={() => status.settings.search, (v) => void web.choose({ search: v })}>
        <SelectTrigger class="w-56"><span class="truncate">{labelOf(searchOptions, status.settings.search)}</span></SelectTrigger>
        <SelectContent align="end">
          {#each searchOptions as o (o.value)}<SelectItem value={o.value}>{o.label}</SelectItem>{/each}
        </SelectContent>
      </Select>
    </SettingRow>
    <SettingRow icon={GlobalIcon} title="Read pages with" description="A linked Cloudflare account renders pages that need JavaScript.">
      <Select items={readOptions} bind:value={() => status.settings.read, (v) => void web.choose({ read: v })}>
        <SelectTrigger class="w-56"><span class="truncate">{labelOf(readOptions, status.settings.read)}</span></SelectTrigger>
        <SelectContent align="end">
          {#each readOptions as o (o.value)}<SelectItem value={o.value}>{o.label}</SelectItem>{/each}
        </SelectContent>
      </Select>
    </SettingRow>
    {#each keyed as p (p.id)}
      <SettingRow icon={KeyMinimalisticIcon} title={p.name} description={p.note}>
        <div class="flex items-center gap-2">
          {#if p.has_key}
            <Badge size="sm" variant="secondary">Key saved</Badge>
            <Button size="sm" variant="ghost" onclick={() => web.setKey(p.id, "")}>Remove</Button>
          {:else}
            <Input class="w-44" type="password" placeholder={p.keyless ? "Optional key" : "API key"} aria-label={`${p.name} API key`} bind:value={drafts[p.id]} />
            <Button size="sm" variant="secondary" disabled={!drafts[p.id]?.trim()} onclick={() => web.setKey(p.id, drafts[p.id] ?? "").then(() => (drafts[p.id] = ""))}>Save</Button>
            <Button size="sm" variant="ghost" onclick={() => openUrl(p.signup)}>Get a key</Button>
          {/if}
        </div>
      </SettingRow>
    {/each}
  {/if}
</SettingsGroup>
