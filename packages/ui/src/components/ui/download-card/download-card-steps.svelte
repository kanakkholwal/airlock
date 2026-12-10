<script lang="ts">
import type { HTMLOlAttributes } from "svelte/elements";
import { cn } from "../../../lib/cn.js";
import { stepState } from "./format";
import { DOWNLOAD_ACTION_GLYPH } from "./icons";
import { downloadCard, downloadStep, downloadStepLabel } from "./variants";
import { getDownloadCard } from "./context";

/** The step track; renders nothing for a single-step job. */
let { class: classProp, ...rest }: { class?: string } & HTMLOlAttributes = $props();

const card = getDownloadCard("DownloadCardSteps");
</script>

{#if card.steps.length > 1}
	<ol {...rest} data-slot="download-card-steps" aria-label="Steps" class={cn(downloadCard().steps(), classProp)}>
		{#each card.steps as entry, index (entry.id)}
			{@const state = stepState(index, card.current)}
			{@const s = downloadStep({ state, failed: card.status === "failed" })}
			<li class={s.item()}>
				{#if index > 0}
					<span aria-hidden="true" class={s.line()}><span class={s.fill()}></span></span>
				{/if}
				<span data-state={state} aria-current={state === "current" ? "step" : undefined} class={s.pill()}>
					{#if state === "done"}
						<svg
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="1.75"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"><path d={DOWNLOAD_ACTION_GLYPH.tick} /></svg
						>
					{:else}
						<span class={s.dot()}>
							{#if state === "current" && card.status === "running"}<span class={s.pulse()}></span>{/if}
						</span>
					{/if}
					<span class={downloadStepLabel({ current: state === "current" })}>{entry.label}</span>
				</span>
			</li>
		{/each}
	</ol>
{/if}
