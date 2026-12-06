import type { AttachmentKind, AttachmentStatus } from "./variants";

/** Every visible or announced string, overridable for other languages. */
export type AttachmentLabels = Record<
	AttachmentStatus | "remove" | "retry" | "open",
	string
> &
	Record<AttachmentKind, string>;

export const ATTACHMENT_LABELS: AttachmentLabels = {
	uploading: "Uploading",
	ready: "Ready",
	error: "Upload failed",
	remove: "Remove",
	retry: "Retry",
	open: "Open",
	image: "Image",
	document: "Document",
	spreadsheet: "Spreadsheet",
	presentation: "Presentation",
	code: "Code",
	video: "Video",
	file: "File",
};
