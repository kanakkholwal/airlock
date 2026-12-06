import { tv, type VariantProps } from "tailwind-variants";

/** The row that holds attachments: one scrolling line in a composer, or wrapped in a message. */
export const attachments = tv({
	base: "flex w-full min-w-0 gap-2",
	variants: {
		variant: {
			scroll:
				"snap-x snap-mandatory overflow-x-auto overscroll-x-contain py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
			wrap: "flex-wrap",
		},
	},
	defaultVariants: { variant: "scroll" },
});

export const attachment = tv({
	slots: {
		// Arrives by unfolding its width (rows for `card`) and folds shut before a removal,
		// so neighbours glide instead of jumping.
		root: [
			"group/attachment relative grid shrink-0 snap-start transition-[grid-template-columns,grid-template-rows,opacity,scale,margin] duration-(--duration-base) ease-(--ease-ui-out)",
			"starting:opacity-0 starting:scale-96 data-[leaving=true]:pointer-events-none data-[leaving=true]:opacity-0 data-[leaving=true]:scale-96 data-[leaving=true]:duration-(--duration-fast)",
			"motion-reduce:transition-none",
		],
		clip: "min-h-0 min-w-0 overflow-hidden",
		surface:
			"relative isolate flex items-center transition-[border-color,background-color] duration-(--duration-dropdown) ease-(--ease-ui-out)",
		// A soft tint of the kind colour with a duotone glyph; images fill it with their thumbnail.
		preview:
			"pointer-events-none relative grid shrink-0 place-items-center overflow-hidden bg-[color-mix(in_oklab,var(--attachment-tone)_10%,transparent)] text-(--attachment-tone) transition-colors duration-(--duration-dropdown)",
		glyph: "size-1/2",
		image: "size-full object-cover",
		type: "font-semibold text-xs",
		// The upload ring sits over a dimmed preview, so progress reads at chip size.
		ring: "pointer-events-none absolute inset-0 grid place-items-center bg-background/60 text-primary",
		ringTrack: "stroke-(--track)",
		ringFill:
			"transition-[stroke-dashoffset] duration-(--duration-overlay) ease-(--ease-ui-out) motion-reduce:transition-none",
		text: "pointer-events-none relative min-w-0 flex-1",
		// The chip's upload ring traces its outline clockwise from the top edge.
		outline:
			"pointer-events-none absolute inset-0 size-full overflow-visible fill-none [stroke-width:2]",
		outlineTrack: "stroke-foreground/10",
		outlineFill:
			"stroke-primary transition-[stroke-dashoffset] duration-(--duration-slow) ease-(--ease-ui-out) [stroke-linecap:round] motion-reduce:transition-none",
		// Stretched under the content, so the whole attachment opens and its actions stay on top.
		open: "absolute inset-0 rounded-[inherit] outline-none transition-colors duration-(--duration-fast) hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-ring",
		name: "truncate font-medium text-foreground text-sm",
		meta: "truncate text-muted-foreground text-xs tabular-nums",
		// Card only: a bar that folds away once the upload settles.
		progress:
			"grid transition-[grid-template-rows,opacity] ease-(--ease-ui-out) motion-reduce:transition-none",
		track: "mt-1.5 h-1 w-full overflow-hidden rounded-full bg-(--track)",
		fill: "h-full w-full origin-left rounded-full bg-primary transition-[scale] duration-(--duration-overlay) ease-(--ease-ui-out) motion-reduce:transition-none",
		action: [
			"grid shrink-0 place-items-center rounded-lg text-muted-foreground outline-none",
			"transition-[background-color,color,scale,opacity] duration-(--duration-press) ease-(--ease-ui-out)",
			"relative z-10 hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:scale-[var(--press-scale-icon)] motion-reduce:transition-none [&_svg]:size-3.5",
		],
		remove: [
			"z-10 grid shrink-0 place-items-center rounded-full outline-none",
			"transition-[background-color,color,scale,opacity] duration-(--duration-press) ease-(--ease-ui-out) focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
		],
	},
	variants: {
		/** `chip`: a compact pill for a composer; `card`: a full-width row with a bar; `tile`: an
		 * image square whose remove button shows on hover or focus. */
		variant: {
			// 56px chip, `rounded-xl` with a `p-1.5` inset, so the badge is the concentric `rounded-md`.
			chip: {
				root: "grid-cols-[1fr] starting:grid-cols-[0fr] data-[leaving=true]:-me-2 data-[leaving=true]:grid-cols-[0fr]",
				surface: "h-14 w-52 gap-2 rounded-xl bg-foreground/[0.04] p-1.5 pe-7",
				preview: "size-11 rounded-md",
				action: "size-7",
				remove:
					"absolute top-1 right-1 size-5 bg-foreground/60 text-background opacity-0 backdrop-blur-sm hover:bg-foreground/80 focus-visible:opacity-100 group-hover/attachment:opacity-100 group-focus-within/attachment:opacity-100 pointer-coarse:opacity-100 [&_svg]:size-3",
			},
			card: {
				root: "w-full grid-rows-[1fr] starting:grid-rows-[0fr] data-[leaving=true]:grid-rows-[0fr]",
				surface: "w-full gap-3 rounded-xl bg-card p-2.5",
				preview: "size-9 rounded-lg",
				meta: "mt-0.5",
				action: "size-7",
				remove:
					"size-7 rounded-lg text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground [&_svg]:size-3.5",
			},
			tile: {
				root: "grid-cols-[1fr] starting:grid-cols-[0fr] data-[leaving=true]:-me-2 data-[leaving=true]:grid-cols-[0fr]",
				surface: "size-20 overflow-hidden rounded-xl bg-card",
				preview: "absolute inset-0 size-full rounded-[inherit] border-0",
				text: "sr-only",
				remove:
					"absolute top-1 right-1 size-6 bg-background/85 text-foreground opacity-0 backdrop-blur-sm group-hover/attachment:opacity-100 group-focus-within/attachment:opacity-100 pointer-coarse:opacity-100 [&_svg]:size-3.5",
			},
		},
		status: {
			uploading: {
				preview: "text-primary",
				progress: "grid-rows-[1fr] opacity-100 duration-(--duration-dropdown)",
			},
			ready: { progress: "grid-rows-[0fr] opacity-0 duration-(--duration-exit)" },
			error: {
				surface: "bg-destructive/8",
				preview: "[--attachment-tone:var(--destructive)]",
				outlineFill: "stroke-destructive",
				meta: "text-destructive-strong",
				progress: "grid-rows-[0fr] opacity-0 duration-(--duration-exit)",
			},
		},
		kind: {
			image: { root: "[--attachment-tone:var(--primary)]" },
			document: { root: "[--attachment-tone:var(--info)]" },
			spreadsheet: { root: "[--attachment-tone:var(--success)]" },
			presentation: { root: "[--attachment-tone:var(--warning)]" },
			code: { root: "[--attachment-tone:var(--violet)]" },
			video: { root: "[--attachment-tone:var(--destructive)]" },
			file: { root: "[--attachment-tone:var(--muted-foreground)]" },
		},
	},
	defaultVariants: { variant: "chip", status: "ready", kind: "file" },
});

export type AttachmentsVariant = NonNullable<VariantProps<typeof attachments>["variant"]>;
export type AttachmentVariant = NonNullable<VariantProps<typeof attachment>["variant"]>;
export type AttachmentStatus = NonNullable<VariantProps<typeof attachment>["status"]>;
export type AttachmentKind = NonNullable<VariantProps<typeof attachment>["kind"]>;

/** A warning for failed uploads, stroke paths on a 16px grid. */
export const ATTACHMENT_ERROR_ICON =
	"M8 5v3.5M8 11h.01M14.5 8a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z";

const PAGE =
	"M7 2.75h6.6L19 8.2V19.5a1.75 1.75 0 0 1-1.75 1.75H7A1.75 1.75 0 0 1 5.25 19.5V4.5A1.75 1.75 0 0 1 7 2.75Z";
// Duotone glyphs on a 24 grid: `shape` is filled at low alpha and outlined, `detail` is line work.
export const ATTACHMENT_GLYPHS: Record<
	AttachmentKind,
	{ shape: string; detail: string }
> = {
	image: {
		shape: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z",
		detail: "m3.5 16.5 4.5-4.5 4 4 2.5-2.5 6 6M15.5 9.5h.01",
	},
	document: { shape: PAGE, detail: "M13.5 3v5.25H19M8.75 12.5h6.5M8.75 16h4.5" },
	spreadsheet: {
		shape: PAGE,
		detail: "M13.5 3v5.25H19M8.5 11.75h7v5.5h-7zM8.5 14.5h7M12 11.75v5.5",
	},
	presentation: {
		shape:
			"M4.75 4h14.5A1.75 1.75 0 0 1 21 5.75v8.5A1.75 1.75 0 0 1 19.25 16H4.75A1.75 1.75 0 0 1 3 14.25v-8.5A1.75 1.75 0 0 1 4.75 4Z",
		detail: "M12 16v4M8.5 20h7M7.5 12.5l2.75-2.75 2 2L16 8",
	},
	code: {
		shape: PAGE,
		detail: "M13.5 3v5.25H19M10.25 12.25 8.5 14l1.75 1.75M13.75 12.25 15.5 14l-1.75 1.75",
	},
	video: {
		shape:
			"M4.75 5h14.5A1.75 1.75 0 0 1 21 6.75v10.5A1.75 1.75 0 0 1 19.25 19H4.75A1.75 1.75 0 0 1 3 17.25V6.75A1.75 1.75 0 0 1 4.75 5Z",
		detail: "M10.25 9.5v5l4.25-2.5Z",
	},
	file: { shape: PAGE, detail: "M13.5 3v5.25H19" },
};

const EXTENSIONS: [AttachmentKind, string[]][] = [
	["image", ["png", "jpg", "jpeg", "gif", "webp", "avif", "svg", "heic"]],
	["video", ["mp4", "mov", "webm", "mkv", "avi"]],
	["spreadsheet", ["xls", "xlsx", "csv", "numbers", "tsv"]],
	["presentation", ["ppt", "pptx", "key", "odp"]],
	[
		"code",
		["ts", "tsx", "js", "jsx", "py", "rs", "go", "json", "css", "html", "svelte", "md"],
	],
	["document", ["doc", "docx", "pdf", "txt", "pages", "rtf", "odt"]],
];

/** The kind a file name implies from its extension; `file` when unknown. */
export function attachmentKind(name: string): AttachmentKind {
	const ext = name.split(".").pop()?.toLowerCase() ?? "";
	return EXTENSIONS.find(([, list]) => list.includes(ext))?.[0] ?? "file";
}

/** The upper-cased extension, e.g. "PDF". */
export const fileType = (name: string) => {
	const dot = name.lastIndexOf(".");
	return dot > 0 && dot < name.length - 1
		? name.slice(dot + 1, dot + 5).toUpperCase()
		: "";
};
