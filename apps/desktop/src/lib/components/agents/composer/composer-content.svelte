<script lang="ts">
import type { Snippet } from "svelte";
import { cn } from "#lib/cn.js";
import type {
	Mention,
	MentionChannel,
	MentionPerson,
	MentionTriggerConfig,
} from "#lib/components/ui/mention-input/mention.js";
import MentionInput from "#lib/components/ui/mention-input/mention-input.svelte";
import { insertAtCaret, pastedFiles, pastedText } from "./paste";
import { composerState } from "./context";

let {
	placeholder = "Ask the agent to do something…",
	minRows = 1,
	maxRows = 8,
	people,
	channels,
	triggers,
	onMentionAdd,
	onMentionClick,
	mentionCard,
	maxSuggestions,
	label = "Prompt",
	class: classProp,
	children,
}: {
	placeholder?: string;
	minRows?: number;
	/** Past this many lines the text scrolls. */
	maxRows?: number;
	/** Offered after `@`; leave it out to turn person mentions off. */
	people?: MentionPerson[];
	/** Offered after `#`; leave it out to turn channel mentions off. */
	channels?: MentionChannel[];
	/** Other trigger characters, e.g. `/` for commands. */
	triggers?: MentionTriggerConfig[];
	onMentionAdd?: (mention: Mention) => void;
	/** Called when a mention in the text is clicked. */
	onMentionClick?: (mention: Mention) => void;
	/** Preview shown on hover, or while the caret rests against a mention. */
	mentionCard?: Snippet<[Mention]>;
	maxSuggestions?: number;
	/** Names the field for assistive tech. */
	label?: string;
	class?: string;
	/** Trailing controls inside the field, such as ComposerSubmit in the split design. */
	children?: Snippet;
} = $props();
const ctx = composerState("ComposerContent");

// Escape stops a reply in flight; an open mention list claims it first.
function onkeydown(event: KeyboardEvent) {
	if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
	if (!ctx.busy || !ctx.onStop) return;
	event.preventDefault();
	ctx.onStop();
}
function onpaste(event: ClipboardEvent) {
	const area = event.target;
	if (!(area instanceof HTMLTextAreaElement) || !event.clipboardData) return;
	const files = pastedFiles(event.clipboardData);
	if (files.length && ctx.onAttach) {
		event.preventDefault();
		ctx.onAttach(files);
		return;
	}
	const text = pastedText(event.clipboardData, ctx.pasteFormat);
	if (text === null) return;
	event.preventDefault();
	insertAtCaret(area, text);
}
</script>

<!-- The text field. Enter sends, Shift+Enter breaks the line; `@` and `#` open suggestions. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div data-slot="composer-content" class={cn(ctx.styles.content(), classProp)} {onkeydown} {onpaste}>
	<div class={ctx.styles.contentField()}>
		<MentionInput
			variant="ghost"
			side="top"
			size={ctx.size}
			value={ctx.draft}
			onValueChange={(next) => (ctx.draft = next)}
			{people}
			{channels}
			{triggers}
			{onMentionAdd}
			onMentionClick={onMentionClick ? (mention) => onMentionClick(mention) : undefined}
			{mentionCard}
			{maxSuggestions}
			submitOnEnter
			onSubmit={() => ctx.submit()}
			{placeholder}
			{minRows}
			{maxRows}
			disabled={ctx.disabled}
			aria-label={label}
		/>
	</div>
	{@render children?.()}
</div>
