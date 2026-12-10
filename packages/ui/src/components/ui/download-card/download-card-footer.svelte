<script lang="ts">
import type { Snippet } from "svelte";
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "../../../lib/cn.js";
import { downloadCard } from "./variants";
import { getDownloadCard } from "./context";

/** Stats and actions; in `framed` it sits on the rim below the content. */
let {
	children,
	class: classProp,
	...rest
}: { children?: Snippet; class?: string } & HTMLAttributes<HTMLDivElement> = $props();

const card = getDownloadCard("DownloadCardFooter");
</script>

<div {...rest} data-slot="download-card-footer" class={cn(downloadCard({ variant: card.variant }).footer(), classProp)}>
	{@render children?.()}
</div>
