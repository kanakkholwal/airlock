import { getContext, hasContext, setContext } from "svelte";
import type { MentionValue } from "#lib/components/ui/mention-input/mention.js";
import type { ComposerPasteFormat } from "./paste";
import type { ComposerSize, ComposerStatus, composer } from "./variants";

export interface ComposerState {
	draft: MentionValue;
	readonly canSubmit: boolean;
	readonly disabled: boolean;
	/** Sending, thinking or streaming. */
	readonly busy: boolean;
	readonly status: ComposerStatus;
	readonly onStop: (() => void) | undefined;
	readonly onRetry: (() => void) | undefined;
	readonly size: ComposerSize;
	readonly onAttach: ((files: File[]) => void) | undefined;
	readonly pasteFormat: ComposerPasteFormat;
	readonly styles: ReturnType<typeof composer>;
	submit(): void;
}

const KEY = Symbol("composer");

/** The root's state behind getters, so every part reads the latest value. */
export const setComposer = (state: ComposerState) => setContext(KEY, state);
export function composerState(part: string): ComposerState {
	if (!hasContext(KEY)) throw new Error(`${part} must be used inside <Composer>`);
	return getContext<ComposerState>(KEY);
}
