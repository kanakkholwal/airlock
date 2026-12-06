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
const ctx = composerState("ComposerFooter");
</script>

<!-- The bottom row:ComposerFooterStart on the left, ComposerFooterEnd on the right. It never wraps. -->
<div data-slot="composer-footer" class={cn(ctx.styles.footer(), classProp)} {...rest}>
	{@render children?.()}
</div>
