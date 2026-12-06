import { tv, type VariantProps } from "tailwind-variants";

// The transcript, scroll button and rail share the first grid cell; the footer owns the second,
// so neither overlay ever sits on the composer.
export const conversation = tv({
	slots: {
		root: "relative grid min-h-0 grid-cols-1 grid-rows-[minmax(0,1fr)_auto] overflow-hidden",
		content: "col-start-1 row-start-1 min-h-0",
		transcript: "mx-auto flex min-h-full w-full flex-col gap-6",
		footer: "col-start-1 row-start-2 min-w-0",
		scrollDock:
			"pointer-events-none z-10 col-start-1 row-start-1 mb-3 self-end justify-self-center",
		scrollButton:
			"pointer-events-auto shadow-(--overlay-shadow) transition-[opacity,translate,scale,background-color] duration-(--duration-dropdown) ease-(--ease-ui-out) data-[state=hidden]:pointer-events-none data-[state=hidden]:translate-y-1.5 data-[state=hidden]:opacity-0 motion-reduce:transition-none",
	},
	variants: {
		// `framed` is Card's rim around the transcript, with the footer in the rim; `plain` has no surface.
		variant: {
			framed: {
				root: "rounded-3xl bg-card p-1",
				content: "rounded-[calc(var(--radius-3xl)-0.25rem)] bg-background",
				transcript: "px-3 py-4 sm:px-4",
				footer: "pt-1",
			},
			plain: { transcript: "px-4 py-6 sm:px-6", footer: "pt-3" },
		},
		// How wide the transcript column grows before it centres.
		size: {
			sm: { transcript: "max-w-xl" },
			default: { transcript: "max-w-3xl" },
			full: { transcript: "max-w-none" },
		},
	},
	defaultVariants: { variant: "plain", size: "default" },
});

export type ConversationVariant = NonNullable<
	VariantProps<typeof conversation>["variant"]
>;

export type ConversationSize = NonNullable<VariantProps<typeof conversation>["size"]>;

export const conversationRail = tv({
	slots: {
		root: "pointer-events-none z-10 col-start-1 row-start-1 flex flex-col items-end justify-center self-stretch justify-self-end pe-1",
		tick: "group/tick pointer-events-auto flex h-6 w-6 items-center justify-end rounded-md pe-0.5 outline-none transition-[background-color,scale] duration-(--duration-fast) hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring active:scale-(--press-scale) motion-reduce:transition-none",
		bar: "h-0.5 w-2.5 rounded-full bg-foreground/20 transition-[width,background-color] duration-(--duration-fast) ease-(--ease-ui-out) group-hover/tick:w-4 group-hover/tick:bg-foreground/50 group-data-[active]/tick:w-5 group-data-[active]/tick:bg-foreground/80 motion-reduce:transition-none",
	},
});
