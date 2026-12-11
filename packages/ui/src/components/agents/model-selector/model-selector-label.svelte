<script lang="ts">
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "#lib/cn.js";
import { getModelSelector } from "./context";

let { class: classProp, children, ...rest }: HTMLAttributes<HTMLDivElement> = $props();
const ctx = getModelSelector("ModelSelectorLabel");
</script>

<div data-slot="model-selector-label" class={cn(ctx.styles.label(), classProp)} {...rest}>
	{@render children?.()}
</div>
