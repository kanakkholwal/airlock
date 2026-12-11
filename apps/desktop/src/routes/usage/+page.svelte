<script lang="ts">
  import IconChartBar from "@tabler/icons-svelte-runes/icons/chart-bar";
  import { inTauri } from "#lib/env.js";
  import { desktopUsageSource } from "#lib/usage-source.js";
  import StateView from "#lib/components/app/state-view.svelte";
  import { UsageScreen } from "@airlock/ui/components/agents/usage/index.js";
  import { ScrollArea } from "@airlock/ui/components/ui/scroll-area/index.js";

  // Decision (product): Usage answers "is running locally paying off, and where do my tokens go".
  // Same canvas and raised pane as the other screens; the body is the screen apps/web shares.
</script>

<div class="flex h-full flex-col bg-(--sidebar)">
  <header class="flex h-12 shrink-0 items-center px-5">
    <h1 class="text-base font-semibold">Usage</h1>
  </header>
  <section class="mx-3 mb-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-background dark:bg-card" aria-label="Usage">
    <ScrollArea maxHeight="100%" scrollbar="hover" class="min-h-0 flex-1">
      <div class="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 pt-6 pb-10">
        <p class="max-w-prose text-sm text-muted-foreground text-pretty">
          Tokens the assistant used, what cloud models cost at their real price, and what running models on this computer saved.
        </p>
        {#if !inTauri()}
          <StateView icon={IconChartBar} title="Open the Airlock app to see its usage" />
        {:else}
          <UsageScreen source={desktopUsageSource} />
        {/if}
      </div>
    </ScrollArea>
  </section>
</div>
