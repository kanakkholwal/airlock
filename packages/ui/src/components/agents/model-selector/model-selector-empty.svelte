<script lang="ts">
import { Command as CommandPrimitive } from "bits-ui";
import type { Snippet } from "svelte";
import { cn } from "#lib/cn.js";
import { getModelSelector } from "./context";

let { class: classProp, children }: { class?: string; children?: Snippet } = $props();
const ctx = getModelSelector("ModelSelectorEmpty");
</script>

<CommandPrimitive.Empty data-slot="model-selector-empty" class={cn(ctx.styles.empty(), classProp)}>
	{#if children}{@render children()}{:else}No models match.{/if}
</CommandPrimitive.Empty>
