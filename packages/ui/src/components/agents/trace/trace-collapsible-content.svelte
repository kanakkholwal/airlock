<script lang="ts">
import type { ComponentProps } from "svelte";
import CollapsibleContent from "#lib/components/ui/collapsible/collapsible-content.svelte";
import { cn } from "#lib/cn.js";
import { traceContext } from "./context";

let { class: classProp, ...rest }: ComponentProps<typeof CollapsibleContent> = $props();
const ctx = traceContext();
const styles = $derived(ctx.styles);
</script>

<CollapsibleContent data-slot="trace-collapsible-content" class={cn(styles.content(), classProp)} {...rest} />
