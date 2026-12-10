<script lang="ts">
  import { ChartIcon } from "@solar-icons/svelte/linear";
  import { inTauri } from "#lib/env.js";
  import { desktopUsageSource } from "#lib/usage-source.js";
  import PageHeader from "#lib/components/app/page-header.svelte";
  import PageScroll from "#lib/components/app/page-scroll.svelte";
  import StateView from "#lib/components/app/state-view.svelte";
  import { UsageScreen } from "@airlock/ui/components/agents/usage/index.js";
</script>

<PageScroll>
  <div class="mx-auto flex w-full max-w-4xl flex-col gap-6 px-6 py-12">
    <PageHeader title="Usage" description="Tokens the assistant used, what cloud models cost at their real price, and what running models on this computer saved." />
    {#if !inTauri()}
      <StateView icon={ChartIcon} title="Open the Airlock app to see its usage" />
    {:else}
      <UsageScreen source={desktopUsageSource} />
    {/if}
  </div>
</PageScroll>
