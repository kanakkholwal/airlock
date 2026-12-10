import type { DownloadCardStatus, DownloadStepState } from "./variants";

const UNITS = ["B", "KB", "MB", "GB", "TB"];

export function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
	const i = Math.min(UNITS.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
	const value = bytes / 1024 ** i;
	return `${i >= 2 ? value.toFixed(1) : Math.round(value)} ${UNITS[i]}`;
}

/** "42 s left", "5 min left", "1 h 20 min left"; empty when it cannot be known. */
export function formatEta(remaining: number, rate: number): string {
	if (remaining <= 0 || rate <= 0) return "";
	const seconds = Math.ceil(remaining / rate);
	if (seconds < 60) return `${seconds} s left`;
	const minutes = Math.ceil(seconds / 60);
	if (minutes < 60) return `${minutes} min left`;
	return `${Math.floor(minutes / 60)} h ${minutes % 60} min left`;
}

/** How a step counts: `bytes` shows sizes and speed, `count` shows items, `percent` a share. */
export type DownloadUnit = "bytes" | "count" | "percent";

/** One step of any job: fetch, upload, export, verify, install, sync, render. */
export type DownloadStep = {
	id: string;
	label: string;
	/** Defaults to `percent`. */
	unit?: DownloadUnit;
	/** What a `count` step counts, singular: "page", "file", "row". */
	noun?: string;
};

/** A plain download is one bytes step, so the track hides and only the bar shows. */
export const DOWNLOAD_STEPS: [DownloadStep, ...DownloadStep[]] = [
	{ id: "download", label: "Download", unit: "bytes" },
];

/** Index of the live step; `done` puts it past the end so every step reads done. */
export function stepIndex(
	steps: DownloadStep[],
	step: string | undefined,
	status: DownloadCardStatus,
) {
	if (status === "done") return steps.length;
	return Math.max(
		0,
		steps.findIndex((entry) => entry.id === step),
	);
}

export const stepState = (index: number, current: number): DownloadStepState =>
	index < current ? "done" : index === current ? "current" : "upcoming";

export type DownloadSnapshot = {
	status: DownloadCardStatus;
	step: DownloadStep;
	value?: number;
	max?: number;
	rate?: number;
	error?: string;
};

/** Share of the live step, 0 to 100; undefined while it cannot be measured. */
export function downloadPercent({ status, step, value, max }: DownloadSnapshot) {
	if (status === "done") return 100;
	if (value === undefined) return undefined;
	const total = max ?? (step.unit === "percent" || !step.unit ? 100 : 0);
	return total > 0 ? Math.min(100, Math.max(0, (value / total) * 100)) : undefined;
}

const counted = (n: number, noun: string) =>
	`${n.toLocaleString()} ${noun}${n === 1 ? "" : "s"}`;

function amount(unit: DownloadUnit, n: number, noun: string) {
	return unit === "bytes" ? formatBytes(n) : counted(n, noun);
}

/** What the job is doing; it changes only with the step or status, so it can animate. */
export function downloadPhase({ status, step, error }: DownloadSnapshot): string {
	if (status === "failed") return error ?? `${step.label} failed`;
	if (status === "done") return `${step.label} complete`;
	if (status === "queued") return "Queued";
	if (status === "paused") return "Paused";
	return step.label;
}

/** The live figures in the step's unit: amounts, speed and time left. Empty when there are none. */
export function downloadDetail(card: DownloadSnapshot): string {
	const { status, step, value, max, rate = 0 } = card;
	const unit = step.unit ?? "percent";
	const noun = step.noun ?? "item";
	if (status === "done") return unit === "bytes" && max ? formatBytes(max) : "";
	if (status !== "running" && status !== "paused") return "";
	const progress =
		value === undefined || unit === "percent"
			? ""
			: max
				? unit === "bytes"
					? `${formatBytes(value)} of ${formatBytes(max)}`
					: `${value.toLocaleString()} of ${counted(max, noun)}`
				: amount(unit, value, noun);
	if (status === "paused") return progress;
	const speed = rate > 0 && unit !== "percent" ? `${amount(unit, rate, noun)}/s` : "";
	const eta = value !== undefined ? formatEta((max ?? 100) - value, rate) : "";
	return [progress, speed, eta].filter(Boolean).join(" · ");
}
