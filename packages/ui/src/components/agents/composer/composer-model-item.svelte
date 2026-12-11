<script lang="ts">
import type { ComponentProps } from "svelte";
import { cn } from "#lib/cn.js";
import RadioGroupItem from "#lib/components/ui/radio-group/radio-group-item.svelte";
import { composerState } from "./context";

let { class: classProp, ...rest }: ComponentProps<typeof RadioGroupItem> = $props();
const ctx = composerState("ComposerModelItem");
</script>

<RadioGroupItem class={cn(ctx.styles.modelItem(), classProp)} {...rest} />
