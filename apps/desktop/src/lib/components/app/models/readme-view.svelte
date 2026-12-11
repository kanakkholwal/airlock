<script lang="ts">
  import IconAlertTriangle from "@tabler/icons-svelte-runes/icons/alert-triangle";
  import IconFileText from "@tabler/icons-svelte-runes/icons/file-text";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { explore } from "#lib/explore.svelte.js";
  import { cleanReadme } from "#lib/readme-clean.js";
  import StateView from "#lib/components/app/state-view.svelte";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { Markdown } from "@airlock/ui/components/ui/markdown/index.js";
  import { Skeleton } from "@airlock/ui/components/ui/skeleton/index.js";

  let { repo }: { repo: string } = $props();

  // Fetched when the README tab is first shown for a repo, then kept for the session.
  $effect(() => void explore.loadReadme(repo));
  const readme = $derived(explore.readmes[repo]);
  const text = $derived(readme?.state === "ok" ? cleanReadme(readme.text) : "");
</script>

{#if !readme || readme.state === "loading"}
  <div class="flex flex-col gap-3" role="status" aria-label="Loading README">
    <Skeleton class="h-6 w-2/3" />
    <Skeleton class="h-4 w-full" />
    <Skeleton class="h-4 w-11/12" />
    <Skeleton class="h-4 w-4/5" />
    <Skeleton class="mt-2 h-24 w-full rounded-xl" />
  </div>
{:else if readme.state === "error"}
  <StateView icon={IconAlertTriangle} tone="warning" title="The README did not load" description={readme.message}>
    {#snippet actions()}<Button size="sm" variant="secondary" onclick={() => explore.loadReadme(repo)}>Try again</Button>{/snippet}
  </StateView>
{:else if !text}
  <StateView icon={IconFileText} title="No README" description="The publisher has not written one." />
{:else}
  <!-- Links open in the browser, never in the app window. -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div
    class="readme max-w-3xl"
    onclick={(e) => {
      const link = (e.target as HTMLElement).closest("a");
      if (!link) return;
      e.preventDefault();
      const href = link.getAttribute("href") ?? "";
      if (/^https?:\/\//i.test(href)) void openUrl(href);
    }}
  >
    <Markdown content={text} />
  </div>
{/if}

<style>
  /* The pane is card coloured, so the shared Markdown's card-coloured code blocks vanish here.
     Long lines wrap: a README in a side pane is read, not edited, and wrapping removes the bar. */
  .readme :global(pre) {
    margin-block: 0.25rem;
    border-radius: 0.75rem;
    background: color-mix(in oklch, var(--muted) 70%, transparent);
    padding: 0.75rem 1rem;
    font-size: 0.8125rem;
    line-height: 1.6;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .readme :global(pre code) {
    background: transparent;
    padding: 0;
    font-size: inherit;
  }
  .readme :global(table) {
    display: block;
    max-width: 100%;
    overflow-x: auto;
    scrollbar-width: thin;
    scrollbar-color: var(--border-strong) transparent;
  }
</style>
