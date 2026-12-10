<script lang="ts">
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "../../../lib/cn.js";
import { type TraceLineStatus, traceLine } from "./variants";

let {
	status,
	class: classProp,
	children,
	...rest
}: HTMLAttributes<HTMLSpanElement> & {
	/** `running` shimmers the title, `error` turns the line red, `pending` dims it. */
	status?: Exclude<TraceLineStatus, "done">;
} = $props();
</script>

<span
	data-slot="trace-line"
	data-status={status}
	class={cn(traceLine({ status: status ?? "done" }), classProp)}
	{...rest}
>
	{@render children?.()}
</span>
