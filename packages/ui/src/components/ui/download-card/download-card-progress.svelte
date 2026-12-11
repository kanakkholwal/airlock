<script lang="ts">
import { cn } from "#lib/cn.js";
import Progress from "#lib/components/ui/progress/progress.svelte";
import { downloadCard } from "./variants";
import { getDownloadCard } from "./context";

/** The live step's bar; it restarts empty when the step changes instead of running backwards. */
let {
	label,
	class: classProp,
}: {
	/** Accessible name, usually the file, model or job name. */
	label: string;
	class?: string;
} = $props();

const card = getDownloadCard("DownloadCardProgress");
const tone = $derived(
	card.status === "failed"
		? "destructive"
		: card.status === "done"
			? "success"
			: "default",
);
</script>

{#key card.steps[card.current]?.id ?? "done"}
	<Progress
		{tone}
		{label}
		value={Math.round(card.percent ?? 0)}
		indeterminate={card.status === "running" && card.percent === undefined}
		class={cn(downloadCard({ status: card.status }).bar(), classProp)}
	/>
{/key}
