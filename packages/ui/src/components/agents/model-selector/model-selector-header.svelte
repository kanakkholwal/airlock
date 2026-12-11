<script lang="ts">
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "#lib/cn.js";
import { getModelSelector } from "./context";

let { class: classProp, children, ...rest }: HTMLAttributes<HTMLDivElement> = $props();
const ctx = getModelSelector("ModelSelectorHeader");
</script>

<div data-slot="model-selector-header" class={cn(ctx.styles.header(), classProp)} {...rest}>
	{@render children?.()}
</div>
