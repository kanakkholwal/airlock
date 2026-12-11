<script lang="ts">
import type { Snippet } from "svelte";
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "#lib/cn.js";
import TextTransition from "#lib/components/text/text-transition/text-transition.svelte";
import { downloadDetail, downloadPhase } from "./format";
import { downloadCard } from "./variants";
import { getDownloadCard } from "./context";

/** The phase, animated only when the step or status changes, then the live figures. */
let {
	children,
	class: classProp,
	...rest
}: {
	children?: Snippet;
	class?: string;
} & HTMLAttributes<HTMLParagraphElement> = $props();

const card = getDownloadCard("DownloadCardStats");
const s = $derived(downloadCard({ status: card.status }));
const detail = $derived(downloadDetail(card));
</script>

<p {...rest} data-slot="download-card-stats" class={cn(s.stats(), classProp)}>
	{#if children}
		{@render children()}
	{:else}
		<TextTransition text={downloadPhase(card)} variant="shared-axis-y" class={s.phase()} />{#if detail}{` · ${detail}`}{/if}
	{/if}
</p>
