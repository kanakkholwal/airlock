<script lang="ts">
import type { Snippet } from "svelte";
import Button from "#lib/components/ui/button/button.svelte";
import { cn } from "#lib/cn.js";

/** The quiet button Pause, Cancel and Retry share: an icon alone, or text when children are given. */
let {
	label,
	glyph,
	onclick,
	children,
	class: classProp,
	...rest
}: {
	label: string;
	glyph: string;
	onclick: () => void;
	children?: Snippet;
	class?: string;
	[key: `data-${string}`]: string;
} = $props();
</script>

<Button
	{...rest}
	size={children ? "sm" : "icon-sm"}
	variant="ghost"
	aria-label={children ? undefined : label}
	class={cn("text-muted-foreground hover:text-foreground", classProp)}
	{onclick}
>
	{#if children}
		{@render children()}
	{:else}
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="1.75"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"><path d={glyph} /></svg
		>
	{/if}
</Button>
