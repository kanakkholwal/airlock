<script lang="ts">
  import { onMount } from "svelte";
  import { when } from "./format";

  let { iso, class: classProp = "" }: { iso: string | null; class?: string } = $props();

  // The server has no local time zone, so the text is set in the browser to avoid a mismatch.
  let text = $state("");
  onMount(() => {
    text = when(iso);
  });
  $effect(() => {
    text = when(iso);
  });
</script>

{#if iso}<time datetime={iso} class="tabular-nums {classProp}">{text}</time>{/if}
