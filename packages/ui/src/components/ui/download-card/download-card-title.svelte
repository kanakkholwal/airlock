<script lang="ts">
import type { Snippet } from "svelte";
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "../../../lib/cn.js";
import { downloadCard } from "./variants";

let {
	children,
	class: classProp,
	...rest
}: {
	children?: Snippet;
	class?: string;
} & HTMLAttributes<HTMLParagraphElement> = $props();
</script>

<p {...rest} data-slot="download-card-title" class={cn(downloadCard().title(), classProp)}>
	{@render children?.()}
</p>
