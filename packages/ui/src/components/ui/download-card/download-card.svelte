<script lang="ts">
import type { Snippet } from "svelte";
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "../../../lib/cn.js";
import { DOWNLOAD_STEPS, type DownloadStep, downloadPercent, stepIndex } from "./format";
import {
	type DownloadCardStatus,
	type DownloadCardVariant,
	downloadCard,
} from "./variants";
import { setDownloadCard } from "./context";

/** Any long job as a card: a step pipeline over a live bar, with every value a prop. */
let {
	steps = DOWNLOAD_STEPS,
	step,
	status = "running",
	value,
	max,
	rate,
	error,
	variant = "framed",
	children,
	class: classProp,
	...rest
}: {
	/** The job's steps in order, each with its own unit; one step hides the track. */
	steps?: DownloadStep[];
	/** Id of the live step. */
	step?: string;
	status?: DownloadCardStatus;
	/** Progress of the live step in its unit; leave it out for an indeterminate bar. */
	value?: number;
	/** Total of the live step; a `percent` step defaults to 100. */
	max?: number;
	/** Units per second; drives speed and time left. */
	rate?: number;
	/** Replaces the stats while `status` is `failed`. */
	error?: string;
	variant?: DownloadCardVariant;
	children?: Snippet;
	class?: string;
} & HTMLAttributes<HTMLDivElement> = $props();

const current = $derived(stepIndex(steps, step, status));
const live = $derived(steps[Math.min(current, steps.length - 1)] ?? DOWNLOAD_STEPS[0]);
const percent = $derived(downloadPercent({ status, step: live, value, max }));

setDownloadCard({
	get steps() {
		return steps;
	},
	get current() {
		return current;
	},
	get status() {
		return status;
	},
	get step() {
		return live;
	},
	get value() {
		return value;
	},
	get max() {
		return max;
	},
	get rate() {
		return rate;
	},
	get error() {
		return error;
	},
	get percent() {
		return percent;
	},
	get variant() {
		return variant;
	},
});
</script>

<div
	{...rest}
	data-slot="download-card"
	data-variant={variant}
	data-status={status}
	data-step={steps[current]?.id}
	class={cn(downloadCard({ variant, status }).root(), classProp)}
>
	{@render children?.()}
	<!-- Announces step and status changes only, not every tick. -->
	<span class="sr-only" role="status">{status === "running" ? live.label : `${live.label}: ${status}`}</span>
</div>
