<script lang="ts">
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "#lib/cn.js";
import { getModelSelector } from "./context";

/** The list column: header and list. In `framed` it is the raised body beside the rail. */
let { class: classProp, children, ...rest }: HTMLAttributes<HTMLDivElement> = $props();
const ctx = getModelSelector("ModelSelectorPane");
</script>

<div data-slot="model-selector-pane" class={cn(ctx.styles.pane(), classProp)} {...rest}>
	{@render children?.()}
</div>
