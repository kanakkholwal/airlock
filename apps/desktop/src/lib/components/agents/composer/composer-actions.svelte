<script lang="ts">
import type { Snippet } from "svelte";
import { button } from "#lib/components/ui/button/variants.js";
import DropdownMenu from "#lib/components/ui/dropdown-menu/dropdown-menu.svelte";
import DropdownMenuContent from "#lib/components/ui/dropdown-menu/dropdown-menu-content.svelte";
import DropdownMenuTrigger from "#lib/components/ui/dropdown-menu/dropdown-menu-trigger.svelte";
import { cn } from "#lib/cn.js";
import { composerState } from "./context";

let {
	open = $bindable(false),
	label = "Add to prompt",
	class: classProp,
	children,
}: {
	open?: boolean;
	/** Names the plus button. */
	label?: string;
	class?: string;
	children?: Snippet;
} = $props();
const ctx = composerState("ComposerActions");
</script>

<!-- The plus button and its menu: sections of ComposerMenuLabel and ComposerMenuItem rows. -->
<DropdownMenu bind:open>
	<DropdownMenuTrigger data-composer="actions" aria-label={label} disabled={ctx.disabled} class={cn(button({ variant: "ghost", size: "icon" }), ctx.styles.actionsTrigger(), classProp)}>
		<svg viewBox="0 0 16 16" fill="none" aria-hidden="true" class="size-4">
			<path d="M8 3.5v9M3.5 8h9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
		</svg>
	</DropdownMenuTrigger>
	<DropdownMenuContent side="top" align="start" class={ctx.styles.menu()}>
		{@render children?.()}
	</DropdownMenuContent>
</DropdownMenu>
