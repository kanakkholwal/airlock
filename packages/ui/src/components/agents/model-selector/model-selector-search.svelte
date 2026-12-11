<script lang="ts">
import { Command as CommandPrimitive } from "bits-ui";
import { cn } from "#lib/cn.js";
import { getModelSelector } from "./context";

/** Quick search: filters by name and description, across every provider while it has text. */
let {
	placeholder = "Quick search",
	class: classProp,
}: { placeholder?: string; class?: string } = $props();
const ctx = getModelSelector("ModelSelectorSearch");
</script>

<span data-slot="model-selector-search" class={cn(ctx.styles.search(), classProp)}>
	<CommandPrimitive.Input
		bind:ref={() => ctx.search, (el) => (ctx.search = el)}
		bind:value={() => ctx.query, (next) => (ctx.query = next)}
		{placeholder}
		aria-label={placeholder}
		class={ctx.styles.searchInput()}
	/>
	<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="text-muted-foreground">
		<path d="m20 20-3.5-3.5M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14Z" />
	</svg>
</span>
