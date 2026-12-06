<script lang="ts">
import type { Snippet } from "svelte";
import type { HTMLAttributes } from "svelte/elements";
import { cn } from "../../../lib/cn.js";
import { transitionMs } from "../../../lib/motion.js";
import { ATTACHMENT_LABELS, type AttachmentLabels } from "./labels";
import {
	type AttachmentKind,
	type AttachmentStatus,
	type AttachmentVariant,
	attachment,
	attachmentKind,
} from "./variants";
import { inAttachmentList, setAttachment } from "./context";

let {
	name,
	status = "ready",
	progress = 0,
	variant = "chip",
	kind: kindProp,
	labels: labelsProp,
	class: classProp,
	children,
	...rest
}: HTMLAttributes<HTMLDivElement> & {
	/** The file name: it names the remove and retry buttons and the announcements. */
	name: string;
	status?: AttachmentStatus;
	/** Upload percentage, 0 to 100, while uploading. */
	progress?: number;
	/** `chip` for a composer, `card` for a full row, `tile` for an image square. */
	variant?: AttachmentVariant;
	/** Sets the badge tint and glyph; defaults to what the name's extension implies. */
	kind?: AttachmentKind;
	labels?: Partial<AttachmentLabels>;
	children?: Snippet;
} = $props();

const kind = $derived(kindProp ?? attachmentKind(name));
const s = $derived(attachment({ variant, status, kind }));
const shown = $derived(Math.min(100, Math.max(0, progress)));
// SVG2 geometry from CSS lets one outline fit the chip at any width.
const OUTLINE_BOX = "[width:calc(100%_-_2px)] [height:calc(100%_-_2px)]";
const labels = $derived({ ...ATTACHMENT_LABELS, ...labelsProp });
const inList = inAttachmentList();
let root = $state<HTMLDivElement>();
let leaving = $state(false);
let after: (() => void) | undefined;

// The fold runs first, then the action; reduced motion skips straight to it.
$effect(() => {
	if (!leaving) return;
	const ms = root ? transitionMs(root) : 0;
	const timer = setTimeout(() => after?.(), ms);
	return () => clearTimeout(timer);
});

setAttachment({
	get name() {
		return name;
	},
	get status() {
		return status;
	},
	get progress() {
		return Math.min(100, Math.max(0, progress));
	},
	get variant() {
		return variant;
	},
	get kind() {
		return kind;
	},
	get labels() {
		return labels;
	},
	get leaving() {
		return leaving;
	},
	leave: (then) => {
		after = then;
		leaving = true;
	},
});
</script>

<div
	bind:this={root}
	role={inList ? "listitem" : undefined}
	data-slot="attachment"
	data-variant={variant}
	data-status={status}
	data-kind={kind}
	data-leaving={leaving}
	class={cn(s.root(), classProp)}
	{...rest}
>
	<div class={s.clip()}>
		<div class={s.surface()}>
			{@render children?.()}
			{#if variant === "chip" && status !== "ready"}
				<svg aria-hidden="true" class={s.outline()}>
					<rect x="1" y="1" rx="13" class={cn(s.outlineTrack(), OUTLINE_BOX)} />
					<rect x="1" y="1" rx="13" pathLength="100" stroke-dasharray="100" stroke-dashoffset={status === "error" ? 0 : 100 - shown} class={cn(s.outlineFill(), OUTLINE_BOX)} />
				</svg>
			{/if}
		</div>
	</div>
	<!-- Announces state changes only; every percent would be noise. -->
	<span class="sr-only" aria-live="polite">{status === "uploading" ? "" : `${name}: ${labels[status]}`}</span>
</div>
