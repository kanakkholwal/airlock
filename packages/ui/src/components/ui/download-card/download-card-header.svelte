<script lang="ts">
import type { Snippet } from "svelte";
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "../../../lib/cn.js";
import { downloadCard } from "./variants";

let {
	children,
	class: classProp,
	...rest
}: { children?: Snippet; class?: string } & HTMLAttributes<HTMLDivElement> = $props();
</script>

<div {...rest} data-slot="download-card-header" class={cn(downloadCard().header(), classProp)}>
	{@render children?.()}
</div>
