<script lang="ts">
import Button from "#lib/components/ui/button/button.svelte";
import { cn } from "#lib/cn.js";
import Spinner from "#lib/components/ui/spinner/spinner.svelte";
import { submitMode } from "./variants";
import { composerState } from "./context";

let {
	sendLabel = "Send prompt",
	waitLabel = "Sending",
	stopLabel = "Stop generating",
	retryLabel = "Retry",
	class: classProp,
}: {
	sendLabel?: string;
	waitLabel?: string;
	stopLabel?: string;
	retryLabel?: string;
	class?: string;
} = $props();
const ctx = composerState("ComposerSubmit");
const mode = $derived(submitMode(ctx.status, !!ctx.onRetry));
const label = $derived(
	{ send: sendLabel, wait: waitLabel, stop: stopLabel, retry: retryLabel }[mode],
);
function onclick() {
	if (mode === "stop") ctx.onStop?.();
	else if (mode === "retry") ctx.onRetry?.();
}
</script>

<!-- Follows `status`: send while idle, a spinner while sending, stop while thinking or streaming, retry on error. -->
<Button
	type={mode === "send" ? "submit" : "button"}
	size="icon"
	data-slot="composer-submit"
	data-mode={mode}
	onclick={mode === "send" ? undefined : onclick}
	disabled={mode === "send" ? !ctx.canSubmit : mode === "stop" ? !ctx.onStop : mode === "wait"}
	aria-label={label}
	class={cn(ctx.styles.submit(), classProp)}
>
	{#key `${mode}-${ctx.status}`}
		<span class={ctx.styles.submitIcon()}>
			{#if mode === "wait"}
				<Spinner size="sm" label={waitLabel} />
			{:else if mode === "stop"}
				<svg viewBox="0 0 20 20" aria-hidden="true" class="size-5">
					{#if ctx.status === "thinking"}
						<circle cx="10" cy="10" r="8.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="14 40" stroke-linecap="round" class="origin-center animate-spin opacity-70 motion-reduce:animate-none" />
					{/if}
					<rect x="6.5" y="6.5" width="7" height="7" rx="1.5" fill="currentColor" />
				</svg>
			{:else}
				<svg viewBox="0 0 16 16" fill="none" aria-hidden="true" class="size-4">
					<path d={mode === "retry" ? "M2.8 8a5.2 5.2 0 1 0 1.6-3.8L2.8 5.8M2.8 2.5v3.3h3.3" : "M8 13V3.5M4 7l4-4 4 4"} stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			{/if}
		</span>
	{/key}
</Button>
