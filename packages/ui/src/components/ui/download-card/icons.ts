import type { DownloadCardStatus } from "./variants";

/** Default media glyph per status, drawn on a 24-unit grid with a 1.75 stroke. */
export const DOWNLOAD_CARD_GLYPH: Record<DownloadCardStatus, string> = {
	queued: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
	running: "M12 4v11m0 0 4-4m-4 4-4-4M5 19h14",
	paused: "M9 6v12M15 6v12",
	done: "m5 12.5 4.5 4.5L19 7.5",
	failed:
		"M12 8v5m0 3.5h.01M10.3 3.9 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
};

export const DOWNLOAD_ACTION_GLYPH = {
	pause: "M9 6v12M15 6v12",
	resume: "M8 5.5v13l10.5-6.5L8 5.5Z",
	cancel: "M18 6 6 18M6 6l12 12",
	retry: "M4 12a8 8 0 0 1 14-5.3M20 4v4h-4M20 12a8 8 0 0 1-14 5.3M4 20v-4h4",
	tick: "m5 12.5 4.5 4.5L19 7.5",
} as const;
