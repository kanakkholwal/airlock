<script lang="ts" generics="T extends string = string">
import type { Snippet } from "svelte";
import Popover from "#lib/components/ui/popover/popover.svelte";
import { type ModelSelectorVariant, modelSelector } from "./variants";
import { setModelSelector } from "./context";

/** Picks a model, optionally by provider, with effort beside it. Typed by your own model ids. */
let {
	value = $bindable(),
	onValueChange,
	provider = $bindable(),
	onProviderChange,
	open = $bindable(false),
	onOpenChange,
	closeOnSelect = true,
	variant = "plain",
	children,
}: {
	value?: T;
	onValueChange?: (value: T) => void;
	/** The provider tab on show; defaults to the chosen model's provider. */
	provider?: string;
	onProviderChange?: (provider: string) => void;
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	/** Close once a model is picked; keep it open to adjust effort after. */
	closeOnSelect?: boolean;
	variant?: ModelSelectorVariant;
	children?: Snippet;
} = $props();

// Items hand back the ids the caller mapped from its own list, so a match narrows to T.
const ids = new Set<string>();
function isModel(next: string): next is T {
	return ids.has(next);
}

let query = $state("");
let sub = $state<string | null>(null);
let root = $state<HTMLElement | null>(null);
let rail = $state<HTMLElement | null>(null);
let search = $state<HTMLInputElement | null>(null);
const styles = $derived(modelSelector({ variant }));

setModelSelector({
	get value() {
		return value ?? "";
	},
	select(next) {
		if (!isModel(next)) return;
		value = next;
		onValueChange?.(next);
		if (closeOnSelect) open = false;
	},
	register(next) {
		ids.add(next);
	},
	get provider() {
		return provider;
	},
	setProvider(next) {
		provider = next;
		onProviderChange?.(next);
	},
	get query() {
		return query;
	},
	set query(next) {
		query = next;
	},
	get sub() {
		return sub;
	},
	set sub(next) {
		sub = next;
	},
	get variant() {
		return variant;
	},
	get styles() {
		return styles;
	},
	get root() {
		return root;
	},
	set root(next) {
		root = next;
	},
	get rail() {
		return rail;
	},
	set rail(next) {
		rail = next;
	},
	get search() {
		return search;
	},
	set search(next) {
		search = next;
	},
});
</script>

<Popover
	bind:open={
		() => open,
		(next) => {
			open = next;
			onOpenChange?.(next);
			if (!next) {
				query = "";
				sub = null;
			}
		}
	}
>
	{@render children?.()}
</Popover>
