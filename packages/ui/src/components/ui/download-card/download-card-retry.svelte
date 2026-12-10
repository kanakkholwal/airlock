<script lang="ts">
import type { Snippet } from "svelte";
import { DOWNLOAD_ACTION_GLYPH } from "./icons";
import { getDownloadCard } from "./context";
import DownloadCardAction from "./download-card-action.svelte";

/** Renders only after a failure, and only with a handler. */
let {
	onRetry,
	children,
	class: classProp,
}: { onRetry?: () => void; children?: Snippet; class?: string } = $props();

const card = getDownloadCard("DownloadCardRetry");
</script>

{#if onRetry && card.status === "failed"}
	<DownloadCardAction data-slot="download-card-retry" label="Retry" glyph={DOWNLOAD_ACTION_GLYPH.retry} onclick={onRetry} {children} class={classProp} />
{/if}
