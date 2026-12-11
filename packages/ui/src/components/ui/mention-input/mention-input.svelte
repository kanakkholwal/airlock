<script lang="ts">
import { type Snippet, tick, untrack } from "svelte";
import Avatar from "#lib/components/ui/avatar/avatar.svelte";
import AvatarFallback from "#lib/components/ui/avatar/avatar-fallback.svelte";
import AvatarImage from "#lib/components/ui/avatar/avatar-image.svelte";
import { cn } from "#lib/cn.js";
import Popover from "#lib/components/ui/popover/popover.svelte";
import PopoverContent from "#lib/components/ui/popover/popover-content.svelte";
import {
	EMPTY_MENTIONS,
	findTrigger,
	initials,
	insertMention,
	MENTION_CARD_CLOSE_MS,
	MENTION_CARD_OPEN_MS,
	type Mention,
	type MentionChannel,
	type MentionPerson,
	type MentionTriggerConfig,
	type MentionValue,
	mentionAtCaret,
	mentionChip,
	mentionKey,
	mentionKeyAt,
	mentionTriggers,
	reconcileMentions,
	snapOutOfMentions,
	suggestMentions,
	syncMentions,
} from "./mention";
import {
	type MentionInputSize,
	type MentionInputVariant,
	mentionInput,
} from "./variants";

let {
	value = $bindable(),
	onValueChange,
	people,
	channels,
	triggers,
	onMentionAdd,
	onSubmit,
	submitOnEnter = false,
	placeholder,
	minRows = 2,
	maxRows = 8,
	side = "bottom",
	size = "default",
	variant = "field",
	maxSuggestions = 6,
	onMentionClick,
	mentionCard,
	disabled = false,
	name,
	"aria-label": ariaLabel = "Message",
	class: classProp,
}: {
	/** Bindable. */
	value?: MentionValue;
	onValueChange?: (value: MentionValue) => void;
	/** People offered after `@`; leave it out to turn person mentions off. */
	people?: MentionPerson[];
	/** Channels offered after `#`; leave it out to turn channel mentions off. */
	channels?: MentionChannel[];
	/** Any other trigger characters, e.g. `/` for commands; they follow `people` and `channels`. */
	triggers?: MentionTriggerConfig[];
	onMentionAdd?: (mention: Mention) => void;
	/** Called when a mention in the text is clicked; tokens show a pointer when set. */
	onMentionClick?: (mention: Mention, event: MouseEvent) => void;
	/** Preview shown on hover, or while the caret rests against a mention. Leave it out for none. */
	mentionCard?: Snippet<[Mention]>;
	/** With `submitOnEnter`, Enter submits and Shift+Enter adds a line. */
	onSubmit?: (value: MentionValue) => void;
	submitOnEnter?: boolean;
	placeholder?: string;
	minRows?: number;
	/** The field grows to this many rows, then scrolls. */
	maxRows?: number;
	/** Which side of the field the suggestions open on. */
	side?: "top" | "bottom";
	size?: MentionInputSize;
	variant?: MentionInputVariant;
	maxSuggestions?: number;
	disabled?: boolean;
	/** Submits the text with mentions as typed. */
	name?: string;
	"aria-label"?: string;
	class?: string;
} = $props();

const uid = $props.id();
const listId = `${uid}-list`;
let own = $state(untrack(() => value ?? EMPTY_MENTIONS));
// Highlights follow the text: a value replaced from outside drops tokens no longer at their offsets.
const current = $derived(syncMentions(value ?? own));
let caret = $state<number | null>(null);
let active = $state(0);
let dismissed = $state<number | null>(null);
let hovered = $state<string>();
let card = $state<{ key: string; via: "pointer" | "caret" } | null>(null);
let cardTimer: ReturnType<typeof setTimeout> | undefined;
const cardId = `${uid}-card`;
const cardMention = $derived(
	card ? current.mentions.find((m) => mentionKey(m) === card?.key) : undefined,
);
$effect(() => () => clearTimeout(cardTimer));

// Hover interest opens after a pause and closes with room to move onto the card.
function scheduleCard(key: string | undefined) {
	clearTimeout(cardTimer);
	if (!mentionCard || key === card?.key) return;
	cardTimer = setTimeout(
		() => (card = key ? { key, via: "pointer" } : null),
		key ? MENTION_CARD_OPEN_MS : MENTION_CARD_CLOSE_MS,
	);
}
const keyAt = (event: MouseEvent) =>
	mirror ? mentionKeyAt(mirror, event.clientX, event.clientY) : undefined;
let area = $state<HTMLTextAreaElement>();
let mirror = $state<HTMLDivElement>();
let lastCaret = 0;

const allTriggers = $derived(mentionTriggers(people, channels, triggers));
const trigger = $derived(
	caret === null ? null : findTrigger(current.text, caret, current.mentions, allTriggers),
);
const open = $derived(!!trigger && trigger.start !== dismissed);
const suggestions = $derived(trigger ? suggestMentions(trigger, maxSuggestions) : []);
const activeIndex = $derived(Math.min(active, Math.max(0, suggestions.length - 1)));

function commit(next: MentionValue) {
	if (value === undefined) own = next;
	else value = next;
	onValueChange?.(next);
}
async function placeCaret(position: number) {
	await tick();
	area?.setSelectionRange(position, position);
}
function choose(index: number) {
	const pick = suggestions[index];
	if (!pick || !trigger || caret === null) return;
	const result = insertMention(current, trigger, caret, pick);
	commit(result.value);
	caret = result.caret;
	active = 0;
	placeCaret(result.caret);
	onMentionAdd?.(result.mention);
}
function syncCaret() {
	if (!area) return;
	let start = snapOutOfMentions(area.selectionStart, current.mentions);
	let end = snapOutOfMentions(area.selectionEnd, current.mentions);
	if (start > end) [start, end] = [end, start];
	if (start !== area.selectionStart || end !== area.selectionEnd)
		area.setSelectionRange(start, end);
	lastCaret = area.selectionStart;
	caret = start === end ? start : null;
	if (!mentionCard) return;
	const near = start === end ? mentionAtCaret(start, current.mentions) : undefined;
	if (near) card = { key: mentionKey(near), via: "caret" };
	else if (card?.via === "caret") card = null;
}
// keyCode 229 catches Safari delivering compositionend before the confirming Enter.
const composing = (event: KeyboardEvent) => event.isComposing || event.keyCode === 229;
function onkeydown(event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
	const el = event.currentTarget;
	lastCaret = el.selectionStart;
	if (open && suggestions.length) {
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			const step = event.key === "ArrowDown" ? 1 : -1;
			active = (activeIndex + step + suggestions.length) % suggestions.length;
			return;
		}
		if (event.key === "Enter" || event.key === "Tab") {
			event.preventDefault();
			choose(activeIndex);
			return;
		}
	}
	if (card && !open && event.key === "Escape") {
		event.preventDefault();
		card = null;
		return;
	}
	if (open && event.key === "Escape") {
		event.preventDefault();
		dismissed = trigger?.start ?? null;
		return;
	}
	const start = el.selectionStart;
	const end = el.selectionEnd;
	// One Backspace or Delete removes a whole mention.
	if (
		start === end &&
		!event.metaKey &&
		(event.key === "Backspace" || event.key === "Delete")
	) {
		const hit = current.mentions.find((m) =>
			event.key === "Backspace"
				? start > m.start && start <= m.end
				: start >= m.start && start < m.end,
		);
		if (hit) {
			event.preventDefault();
			const gap = hit.end - hit.start;
			commit({
				text: current.text.slice(0, hit.start) + current.text.slice(hit.end),
				mentions: current.mentions
					.filter((m) => m !== hit)
					.map((m) =>
						m.start > hit.start ? { ...m, start: m.start - gap, end: m.end - gap } : m,
					),
			});
			caret = hit.start;
			placeCaret(hit.start);
			return;
		}
	}
	if (submitOnEnter && event.key === "Enter" && !event.shiftKey && !composing(event)) {
		event.preventDefault();
		onSubmit?.(current);
	}
}

const s = $derived(mentionInput({ size, variant }));
// A zero-width marker before the open trigger is the popover anchor, so the list follows the caret line.
let anchor = $state<HTMLSpanElement>();
const pieces = $derived.by(() => {
	const out: { text: string; mention?: Mention; anchor?: boolean }[] = [];
	const plain = (from: number, to: number) => {
		if (!open || !trigger || trigger.start < from || trigger.start >= to) {
			out.push({ text: current.text.slice(from, to) });
			return;
		}
		out.push({ text: current.text.slice(from, trigger.start) });
		out.push({ text: "", anchor: true });
		out.push({ text: current.text.slice(trigger.start, to) });
	};
	let at = 0;
	for (const m of current.mentions) {
		plain(at, m.start);
		out.push({ text: current.text.slice(m.start, m.end), mention: m });
		at = m.end;
	}
	plain(at, current.text.length);
	out.push({ text: " " });
	return out;
});
</script>

<div data-slot="mention-input" class={cn(s.root(), classProp)}>
	<div class={s.frame()} style="--mi-min: {minRows}; --mi-max: {maxRows}">
		<div
			bind:this={mirror}
			aria-hidden="true"
			class={s.mirror()}
		>{#each pieces as piece, i (i)}{#if piece.anchor}<span bind:this={anchor}></span>{:else if piece.mention}<span data-mention={mentionKey(piece.mention)} data-hovered={hovered === mentionKey(piece.mention) || card?.key === mentionKey(piece.mention) || undefined} class={s.chip()}>{piece.text}</span>{:else}{piece.text}{/if}{/each}</div>
		<textarea
			bind:this={area}
			role="combobox"
			aria-label={ariaLabel}
			aria-expanded={open}
			aria-controls={open ? listId : undefined}
			aria-autocomplete="list"
			aria-activedescendant={open && suggestions[activeIndex] ? `${listId}-${activeIndex}` : undefined}
			aria-describedby={cardMention ? cardId : undefined}
			data-over-mention={(onMentionClick && hovered) || undefined}
			rows={minRows}
			{disabled}
			{placeholder}
			value={current.text}
			class={s.area()}
			oninput={(event) => {
				const el = event.currentTarget;
				commit({ text: el.value, mentions: reconcileMentions(current, el.value, lastCaret) });
				caret = el.selectionStart === el.selectionEnd ? el.selectionStart : null;
				lastCaret = el.selectionStart;
				active = 0;
				dismissed = null;
				card = null;
			}}
			onselect={syncCaret}
			onkeyup={syncCaret}
			{onkeydown}
			onblur={() => {
				caret = null;
				if (card?.via === "caret") card = null;
			}}
			onpointermove={(event) => {
				hovered = keyAt(event);
				scheduleCard(hovered);
			}}
			onpointerleave={() => {
				hovered = undefined;
				scheduleCard(undefined);
			}}
			onclick={(event) => {
				syncCaret();
				const key = keyAt(event);
				const mention = current.mentions.find((m) => mentionKey(m) === key);
				if (mention) onMentionClick?.(mention, event);
			}}
			onscroll={(event) => {
				if (mirror) mirror.scrollTop = event.currentTarget.scrollTop;
			}}
		></textarea>
	</div>
	<Popover
		{open}
		onOpenChange={(next) => {
			if (!next) dismissed = trigger?.start ?? null;
		}}
	>
		<PopoverContent
			customAnchor={anchor}
			{side}
			align="start"
			sideOffset={6}
			trapFocus={false}
			onOpenAutoFocus={(event) => event.preventDefault()}
			onCloseAutoFocus={(event) => event.preventDefault()}
			id={listId}
			role="listbox"
			aria-label={trigger?.config.label ?? "Suggestions"}
			class={cn(s.list(), "max-h-[min(16rem,var(--bits-popover-content-available-height))] max-w-(--bits-popover-content-available-width)")}
		>
			{#if suggestions.length === 0}<div class={s.empty()}>No matches</div>{/if}
			{#each suggestions as item, index (`${item.char}${item.id}`)}
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<div
					id="{listId}-{index}"
					role="option"
					tabindex="-1"
					aria-selected={index === activeIndex}
					data-active={index === activeIndex}
					class={s.option()}
					onpointerdown={(event) => event.preventDefault()}
					onpointermove={() => (active = index)}
					onclick={() => choose(index)}
				>
					{#if trigger?.config.display === "avatar"}
						<Avatar size="sm" class={s.avatar()}>
							<AvatarFallback>{initials(item.label)}</AvatarFallback>
							{#if item.avatar}<AvatarImage src={item.avatar} alt="" />{/if}
						</Avatar>
					{:else}
						<span aria-hidden="true" class={s.hash()}>{item.char}</span>
					{/if}
					<span class={s.text()}>
						<span class={s.label()}>{item.label}</span>
						{#if item.detail}<span class={s.detail()}>{item.detail}</span>{/if}
					</span>
				</div>
			{/each}
		</PopoverContent>
	</Popover>
	{#if mentionCard}
		<Popover
			open={!!cardMention}
			onOpenChange={(next) => {
				if (!next) card = null;
			}}
		>
			<PopoverContent
				customAnchor={card ? mentionChip(mirror, card.key) : null}
				side="top"
				align="start"
				sideOffset={6}
				trapFocus={false}
				onOpenAutoFocus={(event) => event.preventDefault()}
				onCloseAutoFocus={(event) => event.preventDefault()}
				id={cardId}
				role="tooltip"
				size="sm"
				class={s.card()}
				onpointerenter={() => clearTimeout(cardTimer)}
				onpointerleave={() => scheduleCard(undefined)}
			>
				{#if cardMention}{@render mentionCard(cardMention)}{/if}
			</PopoverContent>
		</Popover>
	{/if}
	{#if name}<input type="hidden" {name} value={current.text} />{/if}
</div>
