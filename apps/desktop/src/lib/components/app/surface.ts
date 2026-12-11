import { getContext, setContext } from "svelte";

// Decision (product): a group is a card on the page background. Inside a raised pane (Settings)
// a second box would nest surfaces, so groups drop the fill and rows keep their hairlines.
const KEY = Symbol("surface");

export function setInsetSurface() {
  setContext(KEY, "inset");
}

/** Fill and inset for a grouped block: a padded card on the page, bare inside a raised pane. */
export function groupFill(): string {
  return getContext(KEY) === "inset" ? "px-1" : "bg-card px-4";
}
