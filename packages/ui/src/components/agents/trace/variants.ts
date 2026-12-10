import { tv, type VariantProps } from "tailwind-variants";

// A list of agent steps: each line is an icon, a title and an optional description; a line can be
// a link, a button or a collapsible that opens its detail.
export const trace = tv({
	slots: {
		root: [
			"flex w-full min-w-0 flex-col gap-2.5",
			// A link or button wrapping a line hugs it and takes the focus ring.
			"*:has-[>[data-slot=trace-line]]:flex *:has-[>[data-slot=trace-line]]:w-fit *:has-[>[data-slot=trace-line]]:min-w-0 *:has-[>[data-slot=trace-line]]:max-w-full *:has-[>[data-slot=trace-line]]:rounded-md *:has-[>[data-slot=trace-line]]:text-left *:has-[>[data-slot=trace-line]]:outline-none *:has-[>[data-slot=trace-line]]:focus-visible:ring-2 *:has-[>[data-slot=trace-line]]:focus-visible:ring-ring",
		],
		icon: "flex size-4 shrink-0 items-center justify-center [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [[data-slot=trace-title]~&]:-ml-1",
		title: "min-w-0 truncate",
		description: "shrink-0 text-muted-foreground/70 tabular-nums",
		collapsible: "flex w-full min-w-0 flex-col",
		// Our Collapsible's chevron moves after the line and turns as it opens.
		trigger: [
			"w-fit min-w-0 max-w-full gap-1 rounded-md p-0 font-normal text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
			"has-[[data-status=error]]:text-destructive-strong [&>[data-slot=collapsible-icon]]:order-last",
		],
		content:
			"mt-2.5 mb-1 ml-[7px] min-w-0 border-border border-l px-0 pr-1 pb-0 pl-4 text-muted-foreground leading-relaxed wrap-break-word",
	},
	variants: {
		/** `plain` sits in a chat turn; `framed` sets the steps on a card. */
		variant: {
			plain: {},
			framed: { root: "rounded-xl bg-card p-4" },
		},
	},
	defaultVariants: { variant: "plain" },
});

export type TraceVariant = NonNullable<VariantProps<typeof trace>["variant"]>;

export const traceLine = tv({
	base: [
		"flex w-fit min-w-0 max-w-full items-center gap-2 text-muted-foreground text-sm transition-colors duration-(--duration-fast)",
		"in-[a,button]:cursor-pointer in-[a:hover,button:hover]:text-foreground",
	],
	variants: {
		/** `running` shimmers the title, `error` turns the line red, `pending` dims it. */
		status: {
			done: "",
			running: [
				"*:data-[slot=trace-title]:animate-[reasoning-shimmer_2s_linear_infinite] *:data-[slot=trace-title]:bg-clip-text *:data-[slot=trace-title]:text-transparent",
				"*:data-[slot=trace-title]:[background:linear-gradient(90deg,var(--muted-foreground)_0%,var(--foreground)_50%,var(--muted-foreground)_100%)_0_0/200%_100%]",
				"motion-reduce:*:data-[slot=trace-title]:animate-none",
			],
			error: "text-destructive-strong in-[a:hover,button:hover]:text-destructive-strong",
			pending: "opacity-60",
		},
	},
	defaultVariants: { status: "done" },
});

export type TraceLineStatus = NonNullable<VariantProps<typeof traceLine>["status"]>;
