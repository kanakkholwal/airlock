import { createContext } from "svelte";
import type { ConversationVariant, conversation } from "./variants";

export type ConversationContext = {
	follow: boolean;
	atBottom: boolean;
	readonly threshold: number;
	readonly variant: ConversationVariant;
	readonly styles: ReturnType<typeof conversation>;
	viewport: HTMLDivElement | null;
	scrollingToBottom: boolean;
	scrollToBottom(behavior?: ScrollBehavior): void;
};

export const [getConversation, setConversation] = createContext<ConversationContext>();
