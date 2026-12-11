<script lang="ts">
import { Command as CommandPrimitive } from "bits-ui";
import type { Snippet } from "svelte";
import { cn } from "#lib/cn.js";
import { getModelSelector } from "./context";

let {
	heading,
	class: classProp,
	children,
}: { heading?: string; class?: string; children?: Snippet } = $props();
const ctx = getModelSelector("ModelSelectorGroup");
</script>

<CommandPrimitive.Group data-slot="model-selector-group" class={cn(ctx.styles.group(), classProp)}>
	{#if heading}
		<CommandPrimitive.GroupHeading>{heading}</CommandPrimitive.GroupHeading>
	{/if}
	<CommandPrimitive.GroupItems>{@render children?.()}</CommandPrimitive.GroupItems>
</CommandPrimitive.Group>
