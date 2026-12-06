<script lang="ts">
import type { Snippet } from "svelte";
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "../../../lib/cn.js";
import { composerState } from "./context";

let {
	class: classProp,
	children,
	...rest
}: HTMLAttributes<HTMLDivElement> & { children?: Snippet } = $props();
const ctx = composerState("ComposerFooterStart");
</script>

<!-- Actions, the mode and anything else; it gives way first when space runs out. -->
<div data-slot="composer-footer-start" class={cn(ctx.styles.footerStart(), classProp)} {...rest}>
	{@render children?.()}
</div>
