import { tv, type VariantProps } from "tailwind-variants";
import type { AttachmentKind, AttachmentStatus } from "#lib/components/agents/attachment/variants.js";

export const composer = tv({
	slots: {
		// Decision (architecture): the corner rides the global radius scale (`--radius-3xl`), so one
		// `--radius` restyles it with Card and the rest; only the round buttons stay pills.
		root: "relative mx-auto flex w-full max-w-[680px] flex-col [--composer-radius:var(--radius-3xl)] transition-[background-color,box-shadow] duration-(--duration-spring-snappy) ease-(--ease-ui-out) data-[disabled]:pointer-events-none data-[disabled]:opacity-60 motion-reduce:transition-none",
		// Header height eases open and shut on grid rows; the strip stays mounted for both edges.
		header:
			"group/header grid grid-rows-[0fr] transition-[grid-template-rows] duration-(--duration-base) ease-(--ease-ui-out) data-[open=true]:grid-rows-[1fr] motion-reduce:transition-none",
		headerInner: "min-h-0 overflow-hidden",
		strip:
			"px-1 pb-1.5 opacity-0 transition-opacity duration-(--duration-base) ease-(--ease-ui-out) group-data-[open=true]/header:opacity-100 motion-reduce:transition-none",
		content: "flex min-w-0 items-end gap-2",
		contentField: "min-w-0 flex-1",
		footer:
			"grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 pt-1 sm:has-[[data-slot=composer-footer-note]]:grid-cols-[auto_minmax(0,1fr)_auto]",
		footerStart: "flex min-w-0 items-center gap-1 [&>*]:min-w-0",
		footerNote:
			"col-start-2 hidden min-w-0 truncate text-center text-muted-foreground text-xs sm:block",
		footerEnd: "col-end-[-1] flex shrink-0 items-center justify-self-end gap-1.5",
		actionsTrigger:
			"shrink-0 rounded-full bg-muted hover:bg-foreground/[0.08] data-[popup-open]:bg-foreground/[0.08] data-[state=open]:bg-foreground/[0.08] [&>svg]:transition-[rotate] [&>svg]:duration-(--duration-fast) [&>svg]:ease-(--ease-spring-snappy) data-[popup-open]:[&>svg]:rotate-45 data-[state=open]:[&>svg]:rotate-45 motion-reduce:[&>svg]:transition-none",
		chip: "inline-flex min-w-0 items-center gap-1.5 rounded-full font-medium text-muted-foreground text-sm outline-none transition-colors duration-(--duration-fast) ease-(--ease-ui-out) hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 data-[popup-open]:bg-foreground/[0.06] data-[state=open]:bg-foreground/[0.06] motion-reduce:transition-none [&>span]:truncate [&_svg]:size-4 [&_svg]:shrink-0",
		modelTrigger:
			"inline-flex min-w-0 max-w-52 items-center gap-1 rounded-full font-medium text-muted-foreground text-sm outline-none transition-colors duration-(--duration-fast) ease-(--ease-ui-out) hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 data-[popup-open]:bg-foreground/[0.06] data-[state=open]:bg-foreground/[0.06] motion-reduce:transition-none [&>span]:truncate",
		modelContent: "w-56 gap-0 p-1",
		modelItem:
			"w-full flex-row-reverse items-center justify-between rounded-lg px-2 py-1.5 text-sm transition-colors duration-(--duration-fast) ease-(--ease-ui-out) has-[[data-checked]]:bg-foreground/[0.06] has-[[data-state=checked]]:bg-foreground/[0.06] motion-reduce:transition-none",
		effort:
			"mt-1 flex flex-col gap-1.5 border-foreground/10 border-t px-2 pt-2 pb-1 text-sm",
		effortHeader: "flex items-baseline gap-1.5 text-muted-foreground text-sm",
		effortValue: "font-medium text-foreground",
		effortTrack:
			"w-full [&_[data-slot=slider-thumb]]:w-6 [&_[data-slot=slider-thumb]]:rounded-lg [&_[data-slot=slider-thumb]]:bg-background [&_[data-slot=slider-thumb]]:shadow-sm [&_[data-slot=slider-thumb]]:before:hidden",
		effortNotches:
			"pointer-events-none absolute inset-x-3 inset-y-0 flex items-center justify-between",
		effortNotch: "h-3.5 w-0.5 rounded-full bg-foreground/25",
		effortEnds: "flex justify-between text-muted-foreground text-xs",
		submit: "shrink-0 rounded-full disabled:opacity-40",
		submitIcon:
			"grid place-items-center transition-[opacity,translate,scale] duration-(--duration-fast) ease-(--ease-spring-snappy) starting:translate-y-[3px] starting:scale-80 starting:opacity-0 motion-reduce:transition-none",
		menu: "w-max min-w-64",
		menuLabel:
			"flex items-center justify-between gap-4 px-2 pt-1.5 pb-1 [&:not(:first-child)]:mt-2 font-medium text-muted-foreground text-xs [&_a]:font-normal [&_a]:transition-colors [&_a:hover]:text-foreground",
		// A row holds title and hint inline; wrapped in ComposerMenuText they stack, icon on the first line.
		menuRow:
			"items-center justify-start gap-3 has-[[data-slot=composer-menu-text]]:items-start has-[[data-slot=composer-menu-text]]:py-2",
		// The current choice gets a trailing check; a second filled row would read like hover.
		menuCheck: "ms-auto size-4 shrink-0 self-center text-foreground",
		menuIcon:
			"grid h-5 w-5 shrink-0 place-items-center text-muted-foreground [&_svg:not([class*='size-'])]:size-4",
		menuText:
			"grid min-w-0 [&>[data-slot=composer-menu-hint]]:ms-0 gap-0.5 [&>[data-slot=composer-menu-hint]]:text-xs [&>[data-slot=composer-menu-hint]]:leading-4",
		menuTitle: "whitespace-nowrap font-medium text-foreground text-sm leading-5",
		menuHint: "ms-0.5 whitespace-nowrap text-muted-foreground text-sm leading-5",
	},
	variants: {
		/** `framed` is Card's rim around a body; `plain` a white card on a hairline; `bare` floats on the overlay shadow; `split` frames only the field. */
		variant: {
			framed: {
				root: "isolate rounded-[calc(var(--composer-radius)+0.25rem)] bg-card p-3 before:absolute before:inset-1 before:-z-10 before:rounded-(--composer-radius) before:bg-background before:content-['']",
				content: "px-1",
			},
			plain: {
				root: "rounded-(--composer-radius) border border-foreground/[0.08] bg-popover p-2 transition-[border-color] has-[textarea:focus-visible]:border-foreground/[0.14]",
				content: "px-1",
			},
			bare: {
				root: "rounded-(--composer-radius) bg-popover p-2 shadow-(--overlay-shadow)",
			},
			// The field is its own hairline surface, the footer unframed under it. Its corner is one step past
			// --radius-3xl so the inline send, inset 6px, stays concentric.
			split: {
				root: [
					"isolate grid grid-cols-1 *:col-start-1 before:-z-10 before:col-start-1 before:row-[1/3] before:rounded-[calc(var(--radius-3xl)+0.25rem)] before:border before:border-foreground/10 before:bg-popover before:shadow-xs before:transition-[border-color] before:content-[''] has-[textarea:focus-visible]:before:border-foreground/20",
					"[&>[data-slot=composer-header]]:row-start-1 [&>[data-slot=composer-header]]:px-2 [&>[data-slot=composer-content]]:row-start-2 [&>[data-slot=composer-footer]]:row-start-3",
				],
				content: "py-1.5 ps-2 pe-1.5",
				footer: "px-2 pt-2",
			},
		},
		// One height per size for every footer control (the control ladder): plus, chips, model and send.
		size: {
			sm: {
				submit: "size-8",
				actionsTrigger: "size-8",
				chip: "h-8 px-2.5",
				modelTrigger: "h-8 px-2.5",
			},
			default: {
				submit: "size-9",
				actionsTrigger: "size-9",
				chip: "h-9 px-3",
				modelTrigger: "h-9 px-3",
			},
			lg: {
				submit: "size-10",
				actionsTrigger: "size-10",
				chip: "h-10 px-3.5",
				modelTrigger: "h-10 px-3.5",
			},
		},
		status: {
			idle: {},
			sending: {},
			thinking: {},
			streaming: {},
			error: {
				submit: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
			},
		},
	},
	defaultVariants: { variant: "framed", size: "default", status: "idle" },
});

export type ComposerVariant = NonNullable<VariantProps<typeof composer>["variant"]>;
export type ComposerSize = NonNullable<VariantProps<typeof composer>["size"]>;
export type ComposerStatus = NonNullable<VariantProps<typeof composer>["status"]>;

/** One file in the header strip. `progress` 0 to 100 draws the ring; leave it out once landed. */
export type ComposerAttachmentData = {
	id: string;
	name: string;
	/** Defaults to what the name's extension implies. */
	kind?: AttachmentKind;
	/** Thumbnail URL for images. */
	src?: string;
	progress?: number;
	/** The upload failed; a string replaces the default "Upload failed" line. */
	error?: boolean | string;
};

/** The Attachment status a data entry maps to. */
export function attachmentStatus(
	a: Pick<ComposerAttachmentData, "progress" | "error">,
): AttachmentStatus {
	if (a.error) return "error";
	return a.progress === undefined ? "ready" : "uploading";
}

export type ComposerSubmitMode = "send" | "wait" | "stop" | "retry";

/** What the submit button does per status: send, wait, stop or retry. */
export function submitMode(
	status: ComposerStatus,
	canRetry: boolean,
): ComposerSubmitMode {
	if (status === "sending") return "wait";
	if (status === "thinking" || status === "streaming") return "stop";
	if (status === "error" && canRetry) return "retry";
	return "send";
}
