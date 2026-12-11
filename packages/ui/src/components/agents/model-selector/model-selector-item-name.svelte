<script lang="ts">
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "#lib/cn.js";
import { getModelSelector } from "./context";

/** The model's name; typing its first letters jumps here. A badge can follow it inside. */
let { class: classProp, children, ...rest }: HTMLAttributes<HTMLSpanElement> = $props();
const ctx = getModelSelector("ModelSelectorItemName");
</script>

<span data-slot="model-selector-item-name" class={cn(ctx.styles.itemName(), classProp)} {...rest}>
	{@render children?.()}
</span>
