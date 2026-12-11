<script lang="ts">
import { Command as CommandPrimitive } from "bits-ui";
import { type Snippet, untrack } from "svelte";
import { cn } from "#lib/cn.js";
import { itemVisible } from "./selector";
import { getModelSelector } from "./context";

/** A model row: compose ItemIcon, ItemText (ItemName, ItemDescription) and, on the chosen model,
 * an effort pill. The check or radio is added at the end. */
let {
	value,
	provider,
	keywords,
	disabled = false,
	class: classProp,
	children,
}: {
	value: string;
	/** The rail tab this model sits under; leave out in the single list. */
	provider?: string;
	/** Words search matches besides the id, e.g. the name and description. */
	keywords?: string[];
	disabled?: boolean;
	class?: string;
	children?: Snippet;
} = $props();

const ctx = getModelSelector("ModelSelectorItem");
const checked = $derived(value === ctx.value);
untrack(() => {
	ctx.register(value);
	// Open on the chosen model's tab.
	if (value === ctx.value && provider && ctx.provider === undefined)
		ctx.setProvider(provider);
});
</script>

{#if itemVisible(provider, ctx.provider, ctx.query)}
	<CommandPrimitive.Item
		{value}
		{keywords}
		{disabled}
		data-slot="model-selector-item"
		data-checked={checked ? "" : undefined}
		aria-checked={checked}
		onSelect={() => ctx.select(value)}
		onpointerenter={() => ctx.sub && (ctx.sub = null)}
		class={cn(ctx.styles.item(), "group/item", classProp)}
	>
		{@render children?.()}
		<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class={ctx.styles.check()}>
			<path d="M5 12.5 10 17l9-10" />
		</svg>
		<span aria-hidden="true" class={ctx.styles.radio()}></span>
	</CommandPrimitive.Item>
{/if}
