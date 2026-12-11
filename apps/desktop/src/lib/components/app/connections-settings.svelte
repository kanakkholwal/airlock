<script lang="ts">
  import { onMount } from "svelte";
  import IconAlertTriangle from "@tabler/icons-svelte-runes/icons/alert-triangle";
  import { connections } from "#lib/connections.svelte.js";
  import { web } from "#lib/web.svelte.js";
  import ConnectionCard from "#lib/components/app/connection-card.svelte";
  import SettingsSkeleton from "#lib/components/app/settings-skeleton.svelte";
  import WebTools from "#lib/components/app/web-tools.svelte";
  import { Alert, AlertDescription } from "@airlock/ui/components/ui/alert/index.js";

  // Decision (product): one place for everything Airlock can link to, grouped by what it is for:
  // model providers first, then web tools. Which tool the assistant uses is chosen right here.
  const providers = $derived(connections.providers.filter((p) => p.id === "cloudflare" || connections.canSignIn(p.id)));
  const linked = $derived(
    providers.filter((p) => connections.list.some((c) => c.provider === p.id)).length +
      (web.status?.providers.filter((p) => !p.local && p.has_key).length ?? 0),
  );
  const total = $derived(providers.length + (web.status?.providers.filter((p) => !p.local).length ?? 0));

  onMount(() => void connections.load());
</script>

{#snippet heading(title: string, description: string)}
  <header class="px-1">
    <h3 class="text-base font-semibold">{title}</h3>
    <p class="text-sm text-muted-foreground text-pretty">{description}</p>
  </header>
{/snippet}

{#if !connections.loaded}
  <SettingsSkeleton groups={1} rows={3} />
{:else}
  <div class="flex flex-col gap-8">
    <p class="flex items-center gap-2 px-1 text-xs text-muted-foreground tabular-nums">
      <span class="size-1.5 rounded-full {linked > 0 ? 'bg-success' : 'bg-muted-foreground/50'}" aria-hidden="true"></span>
      {linked} of {total} connected. Nothing is sent to one until the assistant or you use it.
    </p>
    {#if connections.error}
      <Alert variant="destructive"><IconAlertTriangle size={18} /><AlertDescription>{connections.error}</AlertDescription></Alert>
    {/if}

    <section class="flex flex-col gap-3">
      {@render heading("Model providers", "Run models on your own cloud account.")}
      {#each providers as p (p.id)}
        <ConnectionCard provider={p} />
      {/each}
    </section>

    <section class="flex flex-col gap-3">
      {@render heading("Web tools", "How the assistant searches the web and reads pages.")}
      <WebTools />
    </section>
  </div>
{/if}
