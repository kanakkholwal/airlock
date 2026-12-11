/** A thinking level. `value` is what `onValueChange` gets back; `warning` flags a costly one. */
export type ModelSelectorEffortLevel<T extends string = string> = {
	value: T;
	label: string;
	badge?: string;
	tone?: "default" | "warning";
};

/** Shown in its provider's tab, or from every provider while a search runs. */
export function itemVisible(
	provider: string | undefined,
	active: string | undefined,
	query: string,
): boolean {
	if (query.trim()) return true;
	return provider === undefined || active === undefined || provider === active;
}

/** The next label after `from` starting with `prefix` (case-insensitive), wrapping; -1 if none. */
export function typeaheadMatch(
	labels: readonly string[],
	prefix: string,
	from: number,
): number {
	const needle = prefix.toLowerCase();
	if (!needle) return -1;
	for (let step = 1; step <= labels.length; step++) {
		const i = (from + step) % labels.length;
		if (labels[i]?.toLowerCase().startsWith(needle)) return i;
	}
	return -1;
}

/** Where `value` sits among the levels, so the slider can show it; the first level when unknown. */
export function levelIndex(
	levels: readonly ModelSelectorEffortLevel[],
	value: string,
): number {
	return Math.max(
		0,
		levels.findIndex((level) => level.value === value),
	);
}

/** Typed keys build a prefix for a moment, so "sonn" reaches Sonnet past Sonar. */
export const TYPEAHEAD_MS = 500;
