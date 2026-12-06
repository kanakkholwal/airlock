<script lang="ts">
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { onMount } from "svelte";
  import { CloudIcon, CloudPlusIcon, DangerTriangleIcon, KeyMinimalisticIcon, TrashBin2Icon } from "@solar-icons/svelte/linear";
  import type { Availability, Capability, Connection } from "../../../bindings";
  import { connections } from "#lib/connections.svelte.js";
  import ConfirmDialog from "#lib/components/app/confirm-dialog.svelte";
  import SettingRow from "#lib/components/app/setting-row.svelte";
  import SettingsGroup from "#lib/components/app/settings-group.svelte";
  import SettingsSkeleton from "#lib/components/app/settings-skeleton.svelte";
  import { Alert, AlertDescription } from "@airlock/ui/components/ui/alert/index.js";
  import { Badge } from "@airlock/ui/components/ui/badge/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { Input } from "@airlock/ui/components/ui/input/index.js";

  // Decision (product): linking an account is a key paste, not a setup tour. The app checks the
  // key, picks the account when there is one, and shows what each account can do. The person
  // only types the account ID when the key cannot list accounts or reaches several.
  const capabilityLabel: Record<Capability, string> = { chat: "Chat models", page_reader: "Read web pages" };
  const statusOf: Record<Availability["state"], { text: string; variant: "success" | "secondary" | "warning" | "destructive" }> = {
    ready: { text: "Ready", variant: "success" },
    untested: { text: "Checked on first use", variant: "secondary" },
    not_granted: { text: "Key lacks permission", variant: "warning" },
    failed: { text: "Problem", variant: "destructive" },
  };

  let token = $state("");
  let accountId = $state("");
  let removing = $state<Connection | null>(null);
  let confirmOpen = $state(false);

  const cloudflare = $derived(connections.provider("cloudflare"));

  onMount(() => void connections.load());

  async function connect() {
    if (await connections.addCloudflare(token, accountId)) {
      token = "";
      accountId = "";
    }
  }

  function askRemove(c: Connection) {
    removing = c;
    confirmOpen = true;
  }
</script>

{#if !connections.loaded}
  <SettingsSkeleton groups={2} rows={2} />
{:else}
  {#if connections.error}
    <Alert variant="destructive"><DangerTriangleIcon size={18} /><AlertDescription>{connections.error}</AlertDescription></Alert>
  {/if}

  {#each connections.list as c (c.id)}
    <SettingsGroup id={c.id} icon={CloudIcon} title={c.label} description={`${connections.provider(c.provider)?.name ?? c.provider}${c.account_id ? `, account ${c.account_id}` : ""}`}>
      {#each c.capabilities ?? [] as cap (cap.capability)}
        <SettingRow title={capabilityLabel[cap.capability]} description={cap.availability.state === "failed" ? cap.availability.reason : undefined}>
          <Badge variant={statusOf[cap.availability.state].variant}>{statusOf[cap.availability.state].text}</Badge>
        </SettingRow>
      {/each}
      <SettingRow title="Account">
        <div class="flex items-center gap-1">
          <Button size="sm" variant="ghost" href={`/models?tab=${c.id}`}>Browse models</Button>
          <Button size="sm" variant="ghost" disabled={connections.busy === c.id} onclick={() => connections.probe(c.id)}>Check again</Button>
          <Button size="sm" variant="ghost" aria-label={`Remove ${c.label}`} disabled={connections.busy === c.id} onclick={() => askRemove(c)}>
            <TrashBin2Icon size={16} />
          </Button>
        </div>
      </SettingRow>
    </SettingsGroup>
  {/each}

  <SettingsGroup
    id="connect-cloudflare"
    icon={CloudPlusIcon}
    title="Connect Cloudflare"
    description="Use Workers AI models and page reading on your own Cloudflare account. The key is kept in your system's key store."
  >
    {#if connections.canSignIn("cloudflare")}
      <SettingRow title="Sign in with Cloudflare" description="Opens your browser. You choose the account and what Airlock may use.">
        <Button size="sm" disabled={connections.busy === "new"} onclick={() => connections.signIn("cloudflare")}>
          {connections.busy === "new" ? "Waiting for the browser" : "Sign in"}
        </Button>
      </SettingRow>
    {/if}
    <SettingRow icon={KeyMinimalisticIcon} title={connections.canSignIn("cloudflare") ? "Or use an API token" : "API token"} description={cloudflare ? `Needs: ${(cloudflare.permissions ?? []).join(", ")}, Account Settings Read.` : undefined}>
      <div class="flex items-center gap-2">
        {#if cloudflare?.token_url}
          <Button size="sm" variant="ghost" onclick={() => openUrl(cloudflare.token_url ?? "")}>Create one</Button>
        {/if}
        <Input type="password" class="w-56" placeholder="Paste token" autocomplete="off" bind:value={token} />
      </div>
    </SettingRow>
    <SettingRow title="Account ID" description="Only if the key reaches several accounts or cannot list them.">
      <Input class="w-56" placeholder="Optional" autocomplete="off" bind:value={accountId} />
    </SettingRow>
    <SettingRow title="Check the key and connect">
      <Button size="sm" disabled={!token.trim() || connections.busy === "new"} onclick={connect}>
        {connections.busy === "new" ? "Checking" : "Connect"}
      </Button>
    </SettingRow>
  </SettingsGroup>
{/if}

<ConfirmDialog
  bind:open={confirmOpen}
  title={`Remove ${removing?.label ?? "this account"}?`}
  description="Its key is deleted from this computer. Automations that use it will stop working until you connect it again."
  confirmLabel="Remove"
  onconfirm={() => (removing ? connections.remove(removing.id) : undefined)}
/>
