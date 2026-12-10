<script lang="ts">
  import { shell } from "#lib/app/shell.svelte.js";
  import { cloudUsageSource } from "#lib/app/usage-source.js";
  import { UsageScreen } from "@airlock/ui/components/agents/usage/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { HamburgerMenuIcon } from "@solar-icons/svelte/linear";
</script>

<svelte:head><title>Usage · Airlock</title></svelte:head>

<header class="flex items-center gap-2 px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
  <Button type="button" variant="ghost" size="icon" class="md:hidden" aria-label="Open agents" onclick={() => (shell.menu = true)}><HamburgerMenuIcon size={20} /></Button>
  <div class="min-w-0 flex-1">
    <h2 class="truncate font-heading font-semibold text-sm leading-tight">Usage</h2>
    <p class="truncate text-[0.6875rem] text-muted-foreground">Tokens, spending and what local models saved, across all your agents</p>
  </div>
</header>

<main class="mx-auto w-full max-w-4xl flex-1 overflow-y-auto px-4 pb-8">
  <UsageScreen source={cloudUsageSource} />
</main>
