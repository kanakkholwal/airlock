<script lang="ts">
import type { ComponentProps, Snippet } from "svelte";
import DropdownMenuItem from "#lib/components/ui/dropdown-menu/dropdown-menu-item.svelte";
import { cn } from "#lib/cn.js";
import { composerState } from "./context";

let {
	active = false,
	class: classProp,
	children,
	...rest
}: Omit<ComponentProps<typeof DropdownMenuItem>, "children"> & {
	active?: boolean;
	children?: Snippet;
} = $props();
const ctx = composerState("ComposerMenuItem");
</script>

<!-- One row: a ComposerMenuIcon, a ComposerMenuTitle and optionally a ComposerMenuHint. `active` marks the current choice. -->
<DropdownMenuItem data-active={active || undefined} aria-current={active || undefined} class={cn(ctx.styles.menuRow(), classProp)} {...rest}>
	{@render children?.()}
	{#if active}
		<svg viewBox="0 0 16 16" fill="none" aria-hidden="true" class={ctx.styles.menuCheck()}><path d="m3.5 8.5 3 3 6-7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
	{/if}
</DropdownMenuItem>
