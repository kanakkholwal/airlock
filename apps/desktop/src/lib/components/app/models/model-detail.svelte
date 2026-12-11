<script lang="ts">
  import type { Entry } from "#lib/model-browser.js";
  import HfDetail from "./hf-detail.svelte";
  import LocalDetail from "./local-detail.svelte";
  import RemoteDetail from "./remote-detail.svelte";
  import SpeechDetail from "./speech-detail.svelte";

  let { entry }: { entry: Entry } = $props();
</script>

<!-- Keyed so tabs, picks and confirm dialogs reset when another model opens. -->
{#key entry.key}
  {#if entry.kind === "local"}
    <LocalDetail model={entry.model} />
  {:else if entry.kind === "hf"}
    <HfDetail model={entry.model} />
  {:else if entry.kind === "speech"}
    <SpeechDetail model={entry.model} />
  {:else}
    <RemoteDetail connection={entry.connection} model={entry.model} />
  {/if}
{/key}
