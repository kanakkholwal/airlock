<script lang="ts">
import type { HTMLFormAttributes } from "svelte/elements";
import { cn } from "#lib/cn.js";
import {
	type Mention,
	type MentionValue,
	syncMentions,
} from "#lib/components/ui/mention-input/mention.js";
import type { ComposerPasteFormat } from "./paste";
import {
	type ComposerSize,
	type ComposerStatus,
	type ComposerVariant,
	composer,
} from "./variants";
import { setComposer } from "./context";

let {
	value = $bindable(""),
	onValueChange,
	mentions = $bindable([]),
	onMentionsChange,
	onSubmit,
	status = "idle",
	onStop,
	onRetry,
	disabled = false,
	variant = "framed",
	size = "default",
	onAttach,
	pasteFormat = "plain",
	clearOnSubmit = true,
	class: classProp,
	children,
	...rest
}: Omit<HTMLFormAttributes, "onsubmit"> & {
	/** The text; bindable. */
	value?: string;
	onValueChange?: (value: string) => void;
	/** Bindable. */
	mentions?: Mention[];
	onMentionsChange?: (mentions: Mention[]) => void;
	/** Called with the trimmed text and its mentions; the draft then clears. */
	onSubmit?: (value: string, detail: { mentions: Mention[] }) => void;
	/** Where the reply is: `sending` waits, `thinking` and `streaming` offer stop, `error` offers retry. */
	status?: ComposerStatus;
	onStop?: () => void;
	/** With `status="error"`, the submit button retries through this. */
	onRetry?: () => void;
	disabled?: boolean;
	variant?: ComposerVariant;
	size?: ComposerSize;
	/** Receives files pasted into the field, such as a copied screenshot. Leave it out to ignore them. */
	onAttach?: (files: File[]) => void;
	/** `plain` pastes text only; `markdown` keeps bold, links, lists and code from rich text. */
	pasteFormat?: ComposerPasteFormat;
	/** Empty the field after a send; turn it off where people refine the same prompt. */
	clearOnSubmit?: boolean;
} = $props();

const styles = $derived(composer({ variant, size, status }));
const busy = $derived(
	status === "sending" || status === "thinking" || status === "streaming",
);
// Highlights follow the text, so a value replaced from outside drops stale mentions.
const draft = $derived(syncMentions({ text: value, mentions }));
const canSubmit = $derived(value.trim() !== "" && !disabled && !busy);

function setDraft(next: MentionValue) {
	if (next.text !== value) {
		value = next.text;
		onValueChange?.(next.text);
	}
	if (next.mentions !== mentions) {
		mentions = next.mentions;
		onMentionsChange?.(next.mentions);
	}
}

function submitDraft() {
	if (!canSubmit) return;
	// Trimming the front shifts every offset, so the mentions move with it.
	const lead = value.length - value.trimStart().length;
	onSubmit?.(value.trim(), {
		mentions: draft.mentions.map((m) => ({
			...m,
			start: m.start - lead,
			end: m.end - lead,
		})),
	});
	if (clearOnSubmit) setDraft({ text: "", mentions: [] });
}

setComposer({
	get draft() {
		return draft;
	},
	set draft(next) {
		setDraft(next);
	},
	get canSubmit() {
		return canSubmit;
	},
	get disabled() {
		return disabled;
	},
	get busy() {
		return busy;
	},
	get status() {
		return status;
	},
	get onStop() {
		return onStop;
	},
	get onRetry() {
		return onRetry;
	},
	get size() {
		return size;
	},
	get onAttach() {
		return onAttach;
	},
	get pasteFormat() {
		return pasteFormat;
	},
	get styles() {
		return styles;
	},
	submit: () => submitDraft(),
});
</script>

<!-- The root card: ComposerHeader, ComposerContent and ComposerFooter stack inside it. -->
<form
	data-slot="composer"
	data-variant={variant}
	data-status={status}
	data-disabled={disabled || undefined}
	aria-busy={busy}
	class={cn(styles.root(), classProp)}
	{...rest}
	onsubmit={(event) => {
		event.preventDefault();
		submitDraft();
	}}
>
	{@render children?.()}
</form>
