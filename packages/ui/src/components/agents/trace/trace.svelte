<script lang="ts">
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "../../../lib/cn.js";
import { type TraceVariant, trace } from "./variants";
import { setTrace } from "./context";

/** The steps an agent takes: lines, links, buttons or collapsibles that open their detail. */
let {
	variant = "plain",
	class: classProp,
	children,
	...rest
}: HTMLAttributes<HTMLDivElement> & { variant?: TraceVariant } = $props();

const styles = $derived(trace({ variant }));
setTrace({
	get styles() {
		return styles;
	},
});
</script>

<div data-slot="trace" data-variant={variant} class={cn(styles.root(), classProp)} {...rest}>
	{@render children?.()}
</div>
