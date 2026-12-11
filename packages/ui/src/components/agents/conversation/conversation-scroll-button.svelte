<script lang="ts">
import type { ComponentProps } from "svelte";
import Button from "#lib/components/ui/button/button.svelte";
import { cn } from "#lib/cn.js";
import { getConversation } from "./context";

let {
	label = "Scroll to latest message",
	class: classProp,
	onclick,
	...rest
}: {
	label?: string;
	class?: string;
	onclick?: () => void;
} & Omit<ComponentProps<typeof Button>, "children" | "onclick" | "class"> = $props();

const conversation = getConversation();
const visible = $derived(!conversation.follow && !conversation.atBottom);

function scrollToBottom() {
	const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
	conversation.scrollToBottom(reducedMotion ? "auto" : "smooth");
}
</script>

<!-- Appears once the reader has scrolled away from the bottom; scrolling back down re-engages auto-follow. -->
<div class={conversation.styles.scrollDock()}>
	<Button
		{...rest}
		type="button"
		variant="secondary"
		size="icon"
		roundness="full"
		data-slot="conversation-scroll-button"
		data-state={visible ? "visible" : "hidden"}
		aria-label={label}
		aria-hidden={!visible}
		disabled={!visible}
		tabindex={visible ? undefined : -1}
		class={cn(conversation.styles.scrollButton(), classProp)}
		onclick={() => {
			scrollToBottom();
			onclick?.();
		}}
	>
		<svg viewBox="0 0 16 16" fill="none" aria-hidden="true" class="size-4">
			<path d="M8 3.5V13M4 9l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
		</svg>
	</Button>
</div>
