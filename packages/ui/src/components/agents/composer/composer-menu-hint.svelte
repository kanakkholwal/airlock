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
const ctx = composerState("ComposerMenuHint");
</script>

<span data-slot="composer-menu-hint" class={cn(ctx.styles.menuHint(), classProp)} {...rest}>{@render children?.()}</span>
