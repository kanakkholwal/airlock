<script lang="ts">
import { Command as CommandPrimitive } from "bits-ui";
import { type ComponentProps, type Snippet, untrack } from "svelte";
import { cn } from "#lib/cn.js";
import PopoverContent from "#lib/components/ui/popover/popover-content.svelte";
import { ENABLED_ITEM, getModelSelector, typeahead } from "./context";

/** The panel. Add ModelSelectorProviders for the two-pane layout with a provider rail. */
let {
	label = "Models",
	side = "bottom",
	align = "start",
	sideOffset = 6,
	class: classProp,
	children,
	...rest
}: Omit<ComponentProps<typeof PopoverContent>, "children"> & {
	/** Names the list for assistive tech. */
	label?: string;
	children?: Snippet;
} = $props();

const ctx = getModelSelector("ModelSelectorContent");
let highlight = $state(untrack(() => ctx.value));
const onType = typeahead((value) => (highlight = value));

// The chosen model starts in view; a new tab or search then starts at its first row.
let shown = untrack(() => ({ provider: ctx.provider, query: ctx.query }));
$effect(() => {
	ctx.root
		?.querySelector("[data-command-item][data-checked]")
		?.scrollIntoView({ block: "nearest" });
});
$effect(() => {
	const was = shown;
	shown = { provider: ctx.provider, query: ctx.query };
	// The first tab is set from the chosen model on open, which is not a move.
	if (
		was.query === ctx.query &&
		(was.provider === ctx.provider || was.provider === undefined)
	)
		return;
	const first = ctx.root?.querySelector<HTMLElement>(ENABLED_ITEM);
	if (first?.dataset.value) highlight = first.dataset.value;
});

function onkeydown(event: KeyboardEvent & { currentTarget: EventTarget & HTMLElement }) {
	onType(event);
	const input = event.target instanceof HTMLInputElement ? event.target : null;
	// Items never take focus, so the root opens a side panel and crosses to the rail.
	if (event.key === "ArrowRight" && !input?.value) {
		const row = ctx.root?.querySelector<HTMLElement>(
			'[data-command-item][aria-selected="true"][aria-haspopup]',
		);
		if (row) {
			event.preventDefault();
			row.click();
		}
	}
	if (event.key !== "ArrowLeft" || !ctx.rail) return;
	if (input && (input.selectionStart ?? 0) > 0) return;
	event.preventDefault();
	ctx.rail.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
}
</script>

<PopoverContent
	data-slot="model-selector-content"
	{side}
	{align}
	{sideOffset}
	onOpenAutoFocus={(event) => {
		event.preventDefault();
		(ctx.search ?? ctx.root)?.focus();
	}}
	class={cn(ctx.styles.content(), classProp)}
	{...rest}
>
	<CommandPrimitive.Root
		bind:ref={() => ctx.root, (el) => (ctx.root = el)}
		bind:value={highlight}
		{label}
		loop
		tabindex={-1}
		class={ctx.styles.body()}
		{onkeydown}
	>
		{@render children?.()}
	</CommandPrimitive.Root>
</PopoverContent>
