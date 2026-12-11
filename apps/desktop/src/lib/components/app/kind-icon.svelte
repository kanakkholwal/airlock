<script lang="ts">
  import IconFileText from "@tabler/icons-svelte-runes/icons/file-text";
  import IconFileDescription from "@tabler/icons-svelte-runes/icons/file-description";
  import IconFolders from "@tabler/icons-svelte-runes/icons/folders";
  import IconPhoto from "@tabler/icons-svelte-runes/icons/photo";
  import IconMicrophone from "@tabler/icons-svelte-runes/icons/microphone";
  import IconNotes from "@tabler/icons-svelte-runes/icons/notes";
  import IconListDetails from "@tabler/icons-svelte-runes/icons/list-details";

  // One icon per kind of library item, so a recording looks like a recording everywhere.
  let { kind, size = 16, class: classProp = "" }: { kind: string; size?: number; class?: string } = $props();
</script>

{#if kind === "recording"}
  <IconMicrophone {size} class={classProp} />
{:else if kind === "transcript"}
  <IconFileText {size} class={classProp} />
{:else if kind === "note"}
  <IconNotes {size} class={classProp} />
{:else if kind === "summary"}
  <IconListDetails {size} class={classProp} />
{:else if kind === "file"}
  <IconFileDescription {size} class={classProp} />
{:else if kind === "image"}
  <IconPhoto {size} class={classProp} />
{:else}
  <IconFolders {size} class={classProp} />
{/if}
