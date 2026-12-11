<script lang="ts">
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "#lib/cn.js";
import { getModelSelector } from "./context";

/** A mark before the name, e.g. the provider logo. */
let { class: classProp, children, ...rest }: HTMLAttributes<HTMLSpanElement> = $props();
const ctx = getModelSelector("ModelSelectorItemIcon");
</script>

<span data-slot="model-selector-item-icon" class={cn(ctx.styles.itemIcon(), classProp)} {...rest}>
	{@render children?.()}
</span>
