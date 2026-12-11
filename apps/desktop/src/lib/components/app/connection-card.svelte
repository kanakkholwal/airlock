<script lang="ts">
  import { AddCircleIcon, CloudIcon, LinkRoundIcon, RefreshIcon, TrashBin2Icon } from "@solar-icons/svelte/linear";
  import { goto } from "$app/navigation";
  import type { Connection, ProviderDef } from "../../../bindings";
  import { brandFor } from "#lib/brands.js";
  import { availabilityLabel, capabilityLabel } from "#lib/connection-labels.js";
  import { connections } from "#lib/connections.svelte.js";
  import { formatDate } from "#lib/format.js";
  import BrandMark from "#lib/components/app/brand/brand-mark.svelte";
  import CloudflareConnect from "#lib/components/app/cloudflare-connect.svelte";
  import ConfirmDialog from "#lib/components/app/confirm-dialog.svelte";
  import SplitAction from "#lib/components/app/split-action.svelte";
  import { Badge } from "@airlock/ui/components/ui/badge/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";

  // Decision (product): one card per provider. The header answers "is it linked and what does it
  // give me"; the body lists each account with what it can do, then the form to add one. The
  // form stays closed once an account exists, so the card is a status view first.
  let { provider: p }: { provider: ProviderDef } = $props();

  let adding = $state(false);
  let removing = $state<Connection | null>(null);
  let confirmOpen = $state(false);

  const accounts = $derived(connections.list.filter((c) => c.provider === p.id));
  const modelCount = $derived(accounts.reduce((n, c) => n + (connections.models[c.id]?.length ?? 0), 0));
  const pitch = $derived(
    p.capabilities.includes("chat") && p.capabilities.includes("page_reader")
      ? "Its models in chat, and web pages read on your account"
      : p.capabilities.includes("chat")
        ? "Its models in chat"
        : "Web pages read on your account",
  );
  const status = $derived(
    accounts.length === 0
      ? pitch
      : accounts.length === 1
        ? `Connected on ${formatDate(accounts[0].created_ms)}`
        : `${accounts.length} accounts connected`,
  );
  const showForm = $derived(accounts.length === 0 || adding);
</script>

<article class="overflow-hidden rounded-2xl bg-muted/60 dark:bg-muted/40">
  <header class="flex items-center gap-3.5 px-4 py-4">
    <span class="rounded-xl bg-background p-0.5 shadow-surface"><BrandMark brand={brandFor(p.id)} icon={CloudIcon} /></span>
    <div class="min-w-0 flex-1">
      <div class="flex items-center gap-2">
        <h3 class="truncate text-sm font-semibold">{p.name}</h3>
        {#if modelCount > 0}<Badge size="sm" variant="secondary" class="tabular-nums" title="Models available">{modelCount}</Badge>{/if}
      </div>
      <p class="truncate text-xs text-muted-foreground">{status}</p>
    </div>
    {#if accounts.length > 0 && !adding}
      <Button size="sm" variant="ghost" class="gap-1.5" onclick={() => (adding = true)}><AddCircleIcon size={16} />Add account</Button>
    {/if}
  </header>

  {#if accounts.length > 0}
    <ul class="divide-y divide-border border-t border-border">
      {#each accounts as c (c.id)}
        <li class="flex flex-col gap-3 px-4 py-4">
          <div class="flex items-start justify-between gap-4">
            <div class="min-w-0">
              <p class="truncate text-sm font-medium">{c.label}</p>
              {#if c.account_id}<p class="truncate font-mono text-xs text-muted-foreground" title={c.account_id}>{c.account_id}</p>{/if}
            </div>
            <SplitAction
              variant="secondary"
              disabled={connections.busy === c.id}
              onclick={() => connections.probe(c.id)}
              menuLabel={`More for ${c.label}`}
              items={[
                { label: "See its models", icon: LinkRoundIcon, onselect: () => void goto(`/models?account=${c.id}`) },
                { label: "Remove account", icon: TrashBin2Icon, destructive: true, onselect: () => ((removing = c), (confirmOpen = true)) },
              ]}
            >
              <RefreshIcon size={16} />{connections.busy === c.id ? "Checking" : "Check again"}
            </SplitAction>
          </div>
          {#if (c.capabilities ?? []).length > 0}
            <div class="flex flex-wrap gap-1.5">
              {#each c.capabilities ?? [] as cap (cap.capability)}
                {@const s = availabilityLabel[cap.availability.state]}
                <Badge size="sm" variant={s.variant} title={cap.availability.state === "failed" ? cap.availability.reason : undefined}>
                  {capabilityLabel[cap.capability]}: {s.text.toLowerCase()}
                </Badge>
              {/each}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if showForm && p.id === "cloudflare"}
    <div class="border-t border-border">
      <CloudflareConnect oncancel={accounts.length > 0 ? () => (adding = false) : undefined} />
    </div>
  {:else if showForm && connections.canSignIn(p.id)}
    <div class="flex justify-end border-t border-border px-4 py-3">
      <Button size="sm" disabled={connections.busy === "new"} onclick={() => connections.signIn(p.id)}>Sign in</Button>
    </div>
  {/if}
</article>

<ConfirmDialog
  bind:open={confirmOpen}
  title={`Remove ${removing?.label ?? "this account"}?`}
  description="Its key is deleted from this computer. Automations that use it stop working until you connect it again."
  confirmLabel="Remove"
  onconfirm={() => (removing ? connections.remove(removing.id) : undefined)}
/>
