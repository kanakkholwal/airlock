<script lang="ts">
import type { ComponentProps } from "svelte";
import { cn } from "#lib/cn.js";
import PopoverTrigger from "#lib/components/ui/popover/popover-trigger.svelte";
import { getModelSelector } from "./context";

let {
	class: classProp,
	children,
	...rest
}: ComponentProps<typeof PopoverTrigger> = $props();
const ctx = getModelSelector("ModelSelectorTrigger");
</script>

<PopoverTrigger data-slot="model-selector-trigger" class={cn(ctx.styles.trigger(), classProp)} {...rest}>
	<span class={ctx.styles.triggerLabel()}>{@render children?.()}</span>
	<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
		<path d="m6 9 6 6 6-6" />
	</svg>
</PopoverTrigger>
