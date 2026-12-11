<script lang="ts">
import type { ComponentProps } from "svelte";
import Collapsible from "#lib/components/ui/collapsible/collapsible.svelte";
import { cn } from "#lib/cn.js";
import { traceContext } from "./context";

/** A line that opens its detail; bind `open`, or leave it to the trigger. */
let {
	open = $bindable(false),
	class: classProp,
	...rest
}: ComponentProps<typeof Collapsible> = $props();
const ctx = traceContext();
const styles = $derived(ctx.styles);
</script>

<Collapsible bind:open class={cn(styles.collapsible(), classProp)} {...rest} />
