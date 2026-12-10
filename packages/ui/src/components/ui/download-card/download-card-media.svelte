<script lang="ts">
import type { Snippet } from "svelte";
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "../../../lib/cn.js";
import { DOWNLOAD_CARD_GLYPH } from "./icons";
import { downloadCard } from "./variants";
import { getDownloadCard } from "./context";

/** A status-tinted tile ringed by the live step's progress; children replace the glyph. */
let {
	children,
	class: classProp,
	...rest
}: { children?: Snippet; class?: string } & HTMLAttributes<HTMLDivElement> = $props();

const card = getDownloadCard("DownloadCardMedia");
const s = $derived(downloadCard({ status: card.status }));
</script>

<div {...rest} data-slot="download-card-media" aria-hidden="true" class={cn(s.media(), classProp)}>
	<svg viewBox="0 0 44 44" aria-hidden="true" class={s.mediaRing()}>
		<circle cx="22" cy="22" r="20.5" class={s.mediaTrack()} />
		<circle
			cx="22"
			cy="22"
			r="20.5"
			pathLength="100"
			stroke-dasharray="100"
			stroke-dashoffset={100 - (card.percent ?? 0)}
			class={s.mediaFill()}
		/>
	</svg>
	<span class={s.mediaTile()}>
		{#if children}
			{@render children()}
		{:else}
			{#key card.status}
				<svg
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="1.75"
					stroke-linecap="round"
					stroke-linejoin="round"
					class="pop-in"><path d={DOWNLOAD_CARD_GLYPH[card.status]} /></svg
				>
			{/key}
		{/if}
	</span>
</div>
