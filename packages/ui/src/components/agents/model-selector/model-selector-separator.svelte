<script lang="ts">
import { Command as CommandPrimitive } from "bits-ui";
import { cn } from "#lib/cn.js";
import { getModelSelector } from "./context";

let { class: classProp }: { class?: string } = $props();
const ctx = getModelSelector("ModelSelectorSeparator");
</script>

<CommandPrimitive.Separator
	data-slot="model-selector-separator"
	class={cn(ctx.styles.separator(), classProp)}
/>
