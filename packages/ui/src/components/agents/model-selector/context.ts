import { createContext } from "svelte";
import { TYPEAHEAD_MS, typeaheadMatch } from "./selector";
import type { ModelSelectorVariant, modelSelector } from "./variants";

export const ITEM = "[data-command-item]";
export const ENABLED_ITEM = `${ITEM}:not([aria-disabled="true"])`;

export type ModelSelectorContext = {
	readonly value: string;
	select: (value: string) => void;
	/** Items record their ids so a pick narrows to the caller's id type. */
	register: (value: string) => void;
	readonly provider: string | undefined;
	setProvider: (provider: string) => void;
	query: string;
	sub: string | null;
	readonly variant: ModelSelectorVariant;
	readonly styles: ReturnType<typeof modelSelector>;
	root: HTMLElement | null;
	rail: HTMLElement | null;
	search: HTMLInputElement | null;
};

export const [getModelSelectorContext, setModelSelector] =
	createContext<ModelSelectorContext>();

export function getModelSelector(part: string): ModelSelectorContext {
	const context = getModelSelectorContext();
	if (!context) throw new Error(`${part} must be inside ModelSelector`);
	return context;
}

/** Letters typed on a list jump to the next row whose name starts with them. */
export function typeahead(setHighlight: (value: string) => void) {
	let buffer = "";
	let timer: ReturnType<typeof setTimeout> | undefined;
	return (event: KeyboardEvent & { currentTarget: EventTarget & HTMLElement }) => {
		// Space stays with the list (it selects); only printable letters build the prefix.
		if (
			event.key.length !== 1 ||
			event.key === " " ||
			event.ctrlKey ||
			event.metaKey ||
			event.altKey
		)
			return;
		if (event.target instanceof HTMLInputElement) return;
		const rows = Array.from(
			event.currentTarget.querySelectorAll<HTMLElement>(ENABLED_ITEM),
		);
		clearTimeout(timer);
		buffer += event.key;
		timer = setTimeout(() => (buffer = ""), TYPEAHEAD_MS);
		const current = rows.findIndex((row) => row.getAttribute("aria-selected") === "true");
		const labels = rows.map(
			(row) =>
				row.querySelector("[data-slot=model-selector-item-name]")?.textContent ??
				row.dataset.label ??
				row.textContent ??
				"",
		);
		// A longer prefix may still match the current row, so search from just before it.
		const from = buffer.length > 1 ? current - 1 : current;
		const value =
			rows[typeaheadMatch(labels, buffer, from < -1 ? -1 : from)]?.dataset.value;
		if (value) {
			event.preventDefault();
			setHighlight(value);
		}
	};
}

/** A row that opens a panel beside the list: on select, ArrowRight (from the root) or a short hover. */
export function subRow(ctx: ModelSelectorContext, id: string) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	return {
		toggle: () => (ctx.sub = ctx.sub === id ? null : id),
		// Hover preview is for mice; a tap already toggles through onSelect.
		enter: (event: PointerEvent) => {
			if (event.pointerType !== "mouse") return;
			clearTimeout(timer);
			timer = setTimeout(() => (ctx.sub = id), 120);
		},
		leave: () => clearTimeout(timer),
		set: (open: boolean) => (ctx.sub = open ? id : null),
	};
}
