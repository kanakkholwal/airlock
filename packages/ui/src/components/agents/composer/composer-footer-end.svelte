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
const ctx = composerState("ComposerFooterEnd");
</script>

<!-- The model, voice and send; it keeps its full width. -->
<div data-slot="composer-footer-end" class={cn(ctx.styles.footerEnd(), classProp)} {...rest}>
	{@render children?.()}
</div>
