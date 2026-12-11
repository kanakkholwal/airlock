<script lang="ts">
import { Command as CommandPrimitive } from "bits-ui";
import { cn } from "#lib/cn.js";
import { getModelSelector } from "./context";

let {
	label = "Models",
	class: classProp,
	children,
	...rest
}: CommandPrimitive.ListProps & { label?: string } = $props();
const ctx = getModelSelector("ModelSelectorList");
</script>

<CommandPrimitive.List
	data-slot="model-selector-list"
	aria-label={label}
	class={cn(ctx.styles.list(), classProp)}
	{...rest}
>
	{@render children?.()}
</CommandPrimitive.List>
