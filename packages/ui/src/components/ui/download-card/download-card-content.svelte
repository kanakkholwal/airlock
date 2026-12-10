<script lang="ts">
import type { Snippet } from "svelte";
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "../../../lib/cn.js";
import { downloadCard } from "./variants";
import { getDownloadCard } from "./context";

/** The inset body in `framed`; header, steps and bar go here, the footer stays outside. */
let {
	children,
	class: classProp,
	...rest
}: { children?: Snippet; class?: string } & HTMLAttributes<HTMLDivElement> = $props();

const card = getDownloadCard("DownloadCardContent");
</script>

<div {...rest} data-slot="download-card-content" class={cn(downloadCard({ variant: card.variant }).content(), classProp)}>
	{@render children?.()}
</div>
