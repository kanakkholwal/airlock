import { getContext, setContext } from "svelte";
import type { DownloadSnapshot, DownloadStep } from "./format";
import type { DownloadCardVariant } from "./variants";

export type DownloadCardContext = Readonly<
	DownloadSnapshot & {
		steps: DownloadStep[];
		current: number;
		percent: number | undefined;
		variant: DownloadCardVariant;
	}
>;

const KEY = Symbol("download-card");

export function getDownloadCard(part: string) {
	const context = getContext<DownloadCardContext | undefined>(KEY);
	if (!context) throw new Error(`${part} must be inside DownloadCard`);
	return context;
}
export const setDownloadCard = (context: DownloadCardContext) => setContext(KEY, context);
