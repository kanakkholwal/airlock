<script lang="ts">
import type { HTMLButtonAttributes } from "svelte/elements";
import { cn } from "../../../lib/cn.js";
import { attachment } from "./variants";
import { attachmentState } from "./context";

let { class: classProp, ...rest }: Omit<HTMLButtonAttributes, "children"> = $props();
const ctx = attachmentState("AttachmentOpen");
</script>

<!-- Makes the whole attachment a button, for your own preview or lightbox. -->
<button
	type="button"
	data-slot="attachment-open"
	aria-label="{ctx.labels.open} {ctx.name}"
	disabled={ctx.leaving}
	class={cn(attachment({ variant: ctx.variant }).open(), classProp)}
	{...rest}
></button>
