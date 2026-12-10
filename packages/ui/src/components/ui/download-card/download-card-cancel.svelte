<script lang="ts">
import type { Snippet } from "svelte";
import { DOWNLOAD_ACTION_GLYPH } from "./icons";
import { getDownloadCard } from "./context";
import DownloadCardAction from "./download-card-action.svelte";

/** Renders until the download finishes or fails, and only with a handler. */
let {
	onCancel,
	children,
	class: classProp,
}: { onCancel?: () => void; children?: Snippet; class?: string } = $props();

const card = getDownloadCard("DownloadCardCancel");
</script>

{#if onCancel && card.status !== "done" && card.status !== "failed"}
	<DownloadCardAction data-slot="download-card-cancel" label="Cancel" glyph={DOWNLOAD_ACTION_GLYPH.cancel} onclick={onCancel} {children} class={classProp} />
{/if}
