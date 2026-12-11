<script lang="ts">
import { Tabs as TabsPrimitive } from "bits-ui";
import type { Snippet } from "svelte";
import { cn } from "#lib/cn.js";
import { getModelSelector } from "./context";

let {
	value,
	label,
	class: classProp,
	children,
}: {
	value: string;
	/** The provider's name, read out and shown on hover; the rail shows only the icon. */
	label: string;
	class?: string;
	children?: Snippet;
} = $props();
const ctx = getModelSelector("ModelSelectorProvider");
</script>

<TabsPrimitive.Trigger
	{value}
	aria-label={label}
	title={label}
	data-slot="model-selector-provider"
	class={cn(ctx.styles.railItem(), classProp)}
>
	{@render children?.()}
</TabsPrimitive.Trigger>
