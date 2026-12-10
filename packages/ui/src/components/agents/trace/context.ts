import { createContext } from "svelte";
import { trace } from "./variants";

// Parts style themselves from the root's variant; outside a root they take the defaults.
export const [getTraceContext, setTrace] = createContext<{
	readonly styles: ReturnType<typeof trace>;
}>();

const fallback = { styles: trace() };

/** Read at init; use `.styles` in a `$derived` so a variant change reaches the part. */
export function traceContext(): { readonly styles: ReturnType<typeof trace> } {
	return getTraceContext() ?? fallback;
}
