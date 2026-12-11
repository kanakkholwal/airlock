<script lang="ts">
import type { ComponentProps } from "svelte";
import CollapsibleTrigger from "#lib/components/ui/collapsible/collapsible-trigger.svelte";
import { cn } from "#lib/cn.js";
import { traceContext } from "./context";

let { class: classProp, ...rest }: ComponentProps<typeof CollapsibleTrigger> = $props();
const ctx = traceContext();
const styles = $derived(ctx.styles);
</script>

<CollapsibleTrigger data-slot="trace-collapsible-trigger" class={cn(styles.trigger(), classProp)} {...rest} />
