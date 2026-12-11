<script lang="ts">
import { Command as CommandPrimitive } from "bits-ui";
import type { Snippet } from "svelte";
import Popover from "#lib/components/ui/popover/popover.svelte";
import PopoverContent from "#lib/components/ui/popover/popover-content.svelte";
import { getModelSelector, typeahead } from "./context";

// The panel beside the list that Effort and More open; ArrowLeft or Escape returns to the list.
let {
	open,
	onOpenChange,
	anchor,
	label,
	class: classProp,
	children,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	anchor: HTMLElement | null;
	label: string;
	class?: string;
	children: Snippet;
} = $props();

const ctx = getModelSelector("ModelSelector submenu");
let list = $state<HTMLElement | null>(null);
let highlight = $state("");
const onType = typeahead((value) => (highlight = value));
</script>

<Popover bind:open={() => open, onOpenChange}>
	<PopoverContent
		customAnchor={anchor}
		side="right"
		align="start"
		sideOffset={8}
		alignOffset={-4}
		onOpenAutoFocus={(event) => {
			event.preventDefault();
			list?.focus();
		}}
		onCloseAutoFocus={(event) => {
			event.preventDefault();
			(ctx.search ?? ctx.root)?.focus();
		}}
		class={classProp}
	>
		<CommandPrimitive.Root
			bind:ref={list}
			bind:value={highlight}
			{label}
			loop
			tabindex={-1}
			class="outline-none"
			onkeydown={(event) => {
				onType(event);
				if (event.key === "ArrowLeft") {
					event.preventDefault();
					onOpenChange(false);
				}
			}}
		>
			{@render children()}
		</CommandPrimitive.Root>
	</PopoverContent>
</Popover>
