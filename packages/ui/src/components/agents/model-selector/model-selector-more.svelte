<script lang="ts">
import { Command as CommandPrimitive } from "bits-ui";
import type { Snippet } from "svelte";
import { cn } from "#lib/cn.js";
import { getModelSelector, subRow } from "./context";
import ModelSelectorSub from "./model-selector-sub.svelte";

/** A row that opens more models beside the list; its children are ModelSelectorItems. */
let {
	label = "More models",
	class: classProp,
	children,
}: { label?: string; class?: string; children?: Snippet } = $props();

const ctx = getModelSelector("ModelSelectorMore");
const id = $props.id();
const row = subRow(ctx, id);
let anchor = $state<HTMLElement | null>(null);
</script>

<CommandPrimitive.Item
	bind:ref={anchor}
	value={`more:${id}`}
	keywords={[label]}
	data-slot="model-selector-more"
	aria-haspopup="dialog"
	aria-expanded={ctx.sub === id}
	onSelect={row.toggle}
	onpointerenter={row.enter}
	onpointerleave={row.leave}
	class={cn(ctx.styles.item(), classProp)}
>
	<span class="flex-1">{label}</span>
	<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class={ctx.styles.subChevron()}>
		<path d="m9 6 6 6-6 6" />
	</svg>
</CommandPrimitive.Item>
<ModelSelectorSub open={ctx.sub === id} onOpenChange={row.set} {anchor} {label} class={ctx.styles.sub()}>
	<CommandPrimitive.List aria-label={label} class={ctx.styles.list()}>
		{@render children?.()}
	</CommandPrimitive.List>
</ModelSelectorSub>
