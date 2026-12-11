<script lang="ts">
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "#lib/cn.js";
import { getModelSelector } from "./context";

let { class: classProp, children, ...rest }: HTMLAttributes<HTMLSpanElement> = $props();
const ctx = getModelSelector("ModelSelectorItemDescription");
</script>

<span data-slot="model-selector-item-description" class={cn(ctx.styles.itemDescription(), classProp)} {...rest}>
	{@render children?.()}
</span>
