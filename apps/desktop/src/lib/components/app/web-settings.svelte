<script lang="ts">
  import { onMount } from "svelte";
  import IconAlertTriangle from "@tabler/icons-svelte-runes/icons/alert-triangle";
  import IconWorld from "@tabler/icons-svelte-runes/icons/world";
  import IconKey from "@tabler/icons-svelte-runes/icons/key";
  import IconSearch from "@tabler/icons-svelte-runes/icons/search";
  import { connections } from "#lib/connections.svelte.js";
  import { web } from "#lib/web.svelte.js";
  import SettingRow from "#lib/components/app/setting-row.svelte";
  import SettingsGroup from "#lib/components/app/settings-group.svelte";
  import SettingsSkeleton from "#lib/components/app/settings-skeleton.svelte";
  import { Alert, AlertDescription } from "@airlock/ui/components/ui/alert/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { Select, SelectContent, SelectItem, SelectTrigger } from "@airlock/ui/components/ui/select/index.js";

  // Decision (product): Firecrawl Local is built in and reads pages on this computer. Search
  // needs a provider with the person's key (Firecrawl's cloud first); nothing searches keyless.

  onMount(() => {
    void web.load();
    void connections.load();
  });

  const status = $derived(web.status);
  const ready = (p: { keyless: boolean; has_key: boolean; local: boolean }) => p.local || p.keyless || p.has_key;
  const label = (p: { name: string; keyless: boolean; has_key: boolean; local: boolean }) => (ready(p) ? p.name : `${p.name} (needs a key)`);

  const searchOptions = $derived(
    status
      ? [
          { value: "auto", label: web.autoSearch ? `Automatic (${web.autoSearch.name})` : "Automatic (needs a key)" },
          ...status.providers.filter((p) => p.can_search && !p.local).map((p) => ({ value: p.id, label: label(p) })),
        ]
      : [],
  );
  const readOptions = $derived(
    status
      ? [
          { value: "auto", label: "Firecrawl Local" },
          ...connections.list.filter((c) => c.provider === "cloudflare").map((c) => ({ value: `connection:${c.id}`, label: `${connections.name(c)} (linked account)` })),
          ...status.providers.filter((p) => p.can_read && !p.local).map((p) => ({ value: p.id, label: label(p) })),
        ]
      : [],
  );
  const labelOf = (options: { value: string; label: string }[], value: string) => options.find((o) => o.value === value)?.label ?? value;
</script>

<SettingsGroup id="web" icon={IconWorld} title="Web" description="How the assistant searches the web and reads pages.">
  {#if !status}
    <SettingsSkeleton groups={1} rows={3} />
  {:else}
    {#if web.error}
      <Alert variant="destructive" dismissible><IconAlertTriangle size={18} /><AlertDescription>{web.error}</AlertDescription></Alert>
    {/if}
    <SettingRow icon={IconSearch} title="Search with" description="Where web searches go.">
      <Select items={searchOptions} bind:value={() => status.settings.search, (v) => void web.choose({ search: v })}>
        <SelectTrigger class="w-56"><span class="truncate">{labelOf(searchOptions, status.settings.search)}</span></SelectTrigger>
        <SelectContent align="end">
          {#each searchOptions as o (o.value)}<SelectItem value={o.value}>{o.label}</SelectItem>{/each}
        </SelectContent>
      </Select>
    </SettingRow>
    <SettingRow icon={IconWorld} title="Read pages with" description="A linked Cloudflare account renders pages that need JavaScript.">
      <Select items={readOptions} bind:value={() => status.settings.read, (v) => void web.choose({ read: v })}>
        <SelectTrigger class="w-56"><span class="truncate">{labelOf(readOptions, status.settings.read)}</span></SelectTrigger>
        <SelectContent align="end">
          {#each readOptions as o (o.value)}<SelectItem value={o.value}>{o.label}</SelectItem>{/each}
        </SelectContent>
      </Select>
    </SettingRow>
    <SettingRow icon={IconKey} title="Keys and more tools" description="Add a key for Exa, context.dev, Firecrawl and others.">
      <Button size="sm" variant="secondary" href="/settings?tab=connections">Open Connections</Button>
    </SettingRow>
  {/if}
</SettingsGroup>
