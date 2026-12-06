<script lang="ts">
import type { Snippet } from "svelte";
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "../../../lib/cn.js";
import { composerState } from "./context";

let {
	class: classProp,
	children,
	...rest
}: HTMLAttributes<HTMLSpanElement> & { children?: Snippet } = $props();
const ctx = composerState("ComposerMenuText");
</script>

<!-- Stacks a ComposerMenuTitle over its ComposerMenuHint, for two-line rows. -->
<span data-slot="composer-menu-text" class={cn(ctx.styles.menuText(), classProp)} {...rest}>{@render children?.()}</span>
