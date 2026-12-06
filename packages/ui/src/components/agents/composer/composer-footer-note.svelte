<script lang="ts">
import type { Snippet } from "svelte";
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "../../../lib/cn.js";
import { composerState } from "./context";

let {
	class: classProp,
	children,
	...rest
}: HTMLAttributes<HTMLParagraphElement> & { children?: Snippet } = $props();
const ctx = composerState("ComposerFooterNote");
</script>

<!-- A short centred line between start and end, such as a disclaimer; hidden on narrow screens. -->
<p data-slot="composer-footer-note" class={cn(ctx.styles.footerNote(), classProp)} {...rest}>
	{@render children?.()}
</p>
