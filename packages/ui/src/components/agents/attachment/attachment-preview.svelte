<script lang="ts">
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "../../../lib/cn.js";
import { ATTACHMENT_ERROR_ICON, ATTACHMENT_GLYPHS, attachment } from "./variants";
import { attachmentState } from "./context";

let {
	src,
	class: classProp,
	...rest
}: Omit<HTMLAttributes<HTMLSpanElement>, "children"> & {
	/** Image URL, e.g. an object URL. Without it the preview shows the file type. */
	src?: string;
} = $props();

const ctx = attachmentState("AttachmentPreview");
const s = $derived(attachment({ variant: ctx.variant, status: ctx.status }));
const ring = $derived(ctx.variant === "tile" && ctx.status === "uploading");
const glyph = $derived(ATTACHMENT_GLYPHS[ctx.kind]);
const circumference = 2 * Math.PI * 9;
</script>

<span aria-hidden="true" data-slot="attachment-preview" class={cn(s.preview(), classProp)} {...rest}>
	{#if src && ctx.status !== "error"}
		<img {src} alt="" class={s.image()} />
	{:else if ctx.status === "error"}
		<svg viewBox="0 0 16 16" fill="none" aria-hidden="true" class={s.glyph()}>
			<path d={ATTACHMENT_ERROR_ICON} stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" />
		</svg>
	{:else}
		<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class={s.glyph()}>
			<path d={glyph.shape} fill="currentColor" fill-opacity="0.18" />
			<path d={glyph.detail} />
		</svg>
	{/if}
	{#if ring}
		<span class={s.ring()}>
			<svg viewBox="0 0 24 24" fill="none" aria-hidden="true" class="size-6 -rotate-90">
				<circle cx="12" cy="12" r="9" stroke-width="2.5" class={s.ringTrack()} />
				<circle
					cx="12"
					cy="12"
					r="9"
					stroke-width="2.5"
					stroke-linecap="round"
					stroke="currentColor"
					stroke-dasharray={circumference}
					stroke-dashoffset={circumference * (1 - ctx.progress / 100)}
					class={s.ringFill()}
				/>
			</svg>
		</span>
	{/if}
</span>
