<script lang="ts">
import type { Snippet } from "svelte";
import { DOWNLOAD_ACTION_GLYPH } from "./icons";
import { getDownloadCard } from "./context";
import DownloadCardAction from "./download-card-action.svelte";

/** Pause while running, resume while paused; renders only with the matching handler. */
let {
	onPause,
	onResume,
	children,
	class: classProp,
}: {
	onPause?: () => void;
	onResume?: () => void;
	children?: Snippet;
	class?: string;
} = $props();

const card = getDownloadCard("DownloadCardPause");
</script>

{#if card.status === "running" && onPause}
	<DownloadCardAction data-slot="download-card-pause" label="Pause" glyph={DOWNLOAD_ACTION_GLYPH.pause} onclick={onPause} {children} class={classProp} />
{:else if card.status === "paused" && onResume}
	<DownloadCardAction data-slot="download-card-pause" label="Resume" glyph={DOWNLOAD_ACTION_GLYPH.resume} onclick={onResume} {children} class={classProp} />
{/if}
