<script lang="ts">
  import { HistoryIcon } from "@solar-icons/svelte/linear";
  import { inTauri } from "#lib/env.js";
  import { formatDate } from "#lib/format.js";
  import { desktopRunSource } from "#lib/run-source.js";
  import PageHeader from "#lib/components/app/page-header.svelte";
  import PageScroll from "#lib/components/app/page-scroll.svelte";
  import StateView from "#lib/components/app/state-view.svelte";
  import { RunsScreen } from "@airlock/ui/components/agents/run-inspector/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
</script>

<PageScroll>
  <div class="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-12">
    <PageHeader title="Activity" description="Every reply the assistant worked on, with each step it took: what it searched, read, opened and changed." />
    {#if !inTauri()}
      <StateView icon={HistoryIcon} title="Open the Airlock app to see its activity" />
    {:else}
      <RunsScreen source={desktopRunSource} href={(id) => `/runs/${encodeURIComponent(id)}`} when={(iso) => formatDate(Date.parse(iso))}>
        {#snippet empty()}
          <Button variant="secondary" href="/">Start a chat</Button>
        {/snippet}
      </RunsScreen>
    {/if}
  </div>
</PageScroll>
