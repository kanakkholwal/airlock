<script lang="ts">
  import { openUrl } from "@tauri-apps/plugin-opener";
  import IconArrowUpRight from "@tabler/icons-svelte-runes/icons/arrow-up-right";
  import IconKey from "@tabler/icons-svelte-runes/icons/key";
  import { connections } from "#lib/connections.svelte.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { InputGroup, InputGroupAddon, InputGroupInput } from "@airlock/ui/components/ui/input-group/index.js";
  import { Label } from "@airlock/ui/components/ui/label/index.js";

  // Decision (product): linking an account is a key paste, not a setup tour. The app checks the
  // key, picks the account when there is one, and shows what each account can do. The person
  // only types the account ID when the key cannot list accounts or reaches several.
  let { oncancel }: { oncancel?: () => void } = $props();

  let token = $state("");
  let accountId = $state("");
  const cloudflare = $derived(connections.provider("cloudflare"));
  const canSignIn = $derived(connections.canSignIn("cloudflare"));
  const busy = $derived(connections.busy === "new");

  async function connect() {
    if (await connections.addCloudflare(token, accountId)) {
      token = "";
      accountId = "";
      oncancel?.();
    }
  }
</script>

{#snippet section(id: string, label: string, help: string | undefined, field: import("svelte").Snippet)}
  <div class="flex flex-col gap-2 px-4 py-4">
    <Label for={id}>{label}</Label>
    {@render field()}
    {#if help}<p class="text-xs text-muted-foreground text-pretty">{help}</p>{/if}
  </div>
{/snippet}

<div class="flex flex-col divide-y divide-border">
  {#if canSignIn}
    <div class="flex items-center justify-between gap-4 px-4 py-4">
      <div class="min-w-0">
        <p class="text-sm font-medium">Sign in with Cloudflare</p>
        <p class="text-xs text-muted-foreground text-pretty">Opens your browser. You pick the account and what Airlock may use.</p>
      </div>
      <Button size="sm" disabled={busy} onclick={() => connections.signIn("cloudflare")}>{busy ? "Waiting for the browser" : "Sign in"}</Button>
    </div>
  {/if}

  {#snippet tokenField()}
    <InputGroup>
      <InputGroupInput id="cf-token" type="password" placeholder="Paste a token" autocomplete="off" bind:value={token} />
      <InputGroupAddon align="inline-end"><IconKey size={16} /></InputGroupAddon>
    </InputGroup>
    {#if cloudflare?.token_url}
      <button
        type="button"
        class="inline-flex w-fit items-center gap-1 rounded text-xs text-primary hover:underline hover:underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        onclick={() => openUrl(cloudflare.token_url ?? "")}
      >
        Create a token on Cloudflare <IconArrowUpRight size={12} />
      </button>
    {/if}
  {/snippet}
  {@render section(
    "cf-token",
    canSignIn ? "Or use an API token" : "API token",
    cloudflare ? `Needs ${(cloudflare.permissions ?? []).join(", ")} and Account Settings Read. Kept in your system’s key store.` : undefined,
    tokenField,
  )}

  {#snippet accountField()}
    <InputGroup>
      <InputGroupInput id="cf-account" placeholder="Optional" autocomplete="off" bind:value={accountId} />
    </InputGroup>
  {/snippet}
  {@render section("cf-account", "Account ID", "Only if the token reaches several accounts or cannot list them.", accountField)}

  <div class="flex items-center justify-end gap-2 px-4 py-3">
    {#if oncancel}<Button size="sm" variant="ghost" onclick={oncancel}>Cancel</Button>{/if}
    <Button size="sm" disabled={!token.trim() || busy} onclick={connect}>{busy ? "Checking the token" : "Connect"}</Button>
  </div>
</div>
