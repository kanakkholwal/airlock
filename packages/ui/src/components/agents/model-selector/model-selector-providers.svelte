<script lang="ts">
import { Tabs as TabsPrimitive } from "bits-ui";
import type { Snippet } from "svelte";
import { cn } from "#lib/cn.js";
import { getModelSelector } from "./context";

/** The provider rail: a vertical tab list as tall as the list beside it, scrolling on its own. */
let {
	label = "Providers",
	class: classProp,
	children,
}: { label?: string; class?: string; children?: Snippet } = $props();
const ctx = getModelSelector("ModelSelectorProviders");

function onkeydown(event: KeyboardEvent) {
	// The list owns the arrows past here; the rail keeps its own.
	if (event.key === "ArrowRight") {
		event.preventDefault();
		(ctx.search ?? ctx.root)?.focus();
	}
	if (event.key.startsWith("Arrow") || event.key === "Home" || event.key === "End")
		event.stopPropagation();
}
</script>

<TabsPrimitive.Root
	value={ctx.provider ?? ""}
	onValueChange={(next) => ctx.setProvider(next)}
	orientation="vertical"
	loop
	class="contents"
>
	<TabsPrimitive.List
		bind:ref={() => ctx.rail, (el) => (ctx.rail = el)}
		data-slot="model-selector-providers"
		aria-label={label}
		class={cn(ctx.styles.rail(), classProp)}
		{onkeydown}
	>
		{@render children?.()}
	</TabsPrimitive.List>
</TabsPrimitive.Root>
