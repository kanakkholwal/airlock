<script lang="ts">
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "#lib/cn.js";
import { getModelSelector } from "./context";

let { class: classProp, children, ...rest }: HTMLAttributes<HTMLSpanElement> = $props();
const ctx = getModelSelector("ModelSelectorItemText");
</script>

<span data-slot="model-selector-item-text" class={cn(ctx.styles.itemText(), classProp)} {...rest}>
	{@render children?.()}
</span>
