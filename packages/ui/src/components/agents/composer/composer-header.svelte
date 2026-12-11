<script lang="ts">
import type { Snippet } from "svelte";
import type { HTMLAttributes } from "svelte/elements";
import Attachments from "#lib/components/agents/attachment/attachments.svelte";
import { cn } from "#lib/cn.js";
import type { ComposerAttachmentData } from "./variants";
import ComposerAttachment from "./composer-attachment.svelte";
import { composerState } from "./context";

let {
	attachments,
	onRemoveAttachment,
	onOpenAttachment,
	class: classProp,
	children,
	...rest
}: HTMLAttributes<HTMLDivElement> & {
	/** Tiles to show; pass children instead to render your own. */
	attachments?: ComposerAttachmentData[];
	onRemoveAttachment?: (id: string) => void;
	/** Makes every tile a button, for your own preview or lightbox. */
	onOpenAttachment?: (attachment: ComposerAttachmentData) => void;
	children?: Snippet;
} = $props();
const ctx = composerState("ComposerHeader");
let strip = $state<HTMLDivElement>();
let open = $state(false);

$effect(() => {
	const el = strip;
	if (!el) return;
	const update = () => (open = !!el.querySelector("[data-slot=attachment]"));
	update();
	const observer = new MutationObserver(update);
	observer.observe(el, { childList: true, subtree: true });
	return () => observer.disconnect();
});
</script>

<!-- The attachment strip above the text. It eases open with its first attachment and shut after its last. -->
<div data-slot="composer-header" data-open={open} inert={!open} class={cn(ctx.styles.header(), classProp)} {...rest}>
	<div class={ctx.styles.headerInner()}>
		<div bind:this={strip} class={ctx.styles.strip()}>
			<Attachments>
				{#each attachments ?? [] as attachment (attachment.id)}
					<ComposerAttachment
						{attachment}
						onRemove={onRemoveAttachment ? () => onRemoveAttachment(attachment.id) : undefined}
						onOpen={onOpenAttachment ? () => onOpenAttachment(attachment) : undefined}
					/>
				{/each}
				{@render children?.()}
			</Attachments>
		</div>
	</div>
</div>
