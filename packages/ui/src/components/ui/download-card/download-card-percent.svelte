<script lang="ts">
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "#lib/cn.js";
import RollingDigits from "#lib/components/text/rolling-digits/rolling-digits.svelte";
import { downloadCard } from "./variants";
import { getDownloadCard } from "./context";

/** The live step's share as a rolling figure; hidden while unmeasured, queued or done. */
let { class: classProp, ...rest }: { class?: string } & HTMLAttributes<HTMLSpanElement> =
	$props();

const card = getDownloadCard("DownloadCardPercent");
</script>

{#if card.percent !== undefined && card.status !== "queued" && card.status !== "done"}
	<span
		{...rest}
		data-slot="download-card-percent"
		aria-hidden="true"
		class={cn(downloadCard({ status: card.status }).percent(), classProp)}
		><RollingDigits value={Math.floor(card.percent)} variant="odometer" coalesce startOnView={false} />%</span
	>
{/if}
