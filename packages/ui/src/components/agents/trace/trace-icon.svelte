<script lang="ts">
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "../../../lib/cn.js";
import { traceContext } from "./context";

let { class: classProp, children, ...rest }: HTMLAttributes<HTMLSpanElement> = $props();
const ctx = traceContext();
const styles = $derived(ctx.styles);
</script>

<span data-slot="trace-icon" aria-hidden="true" class={cn(styles.icon(), classProp)} {...rest}>
	{@render children?.()}
</span>
