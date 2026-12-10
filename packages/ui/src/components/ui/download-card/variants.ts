import { tv, type VariantProps } from "tailwind-variants";

export const downloadCard = tv({
	slots: {
		root: "@container flex min-w-0 flex-col",
		content: "flex min-w-0 flex-col gap-4",
		header: "flex items-center gap-3",
		media: "relative grid size-11 shrink-0 place-items-center",
		mediaRing:
			"absolute inset-0 size-full -rotate-90 overflow-visible transition-opacity duration-(--duration-base)",
		mediaTrack: "fill-none stroke-current stroke-[2.5] opacity-15",
		mediaFill:
			"fill-none stroke-current stroke-[2.5] [stroke-linecap:round] transition-[stroke-dashoffset] duration-(--duration-slow) ease-(--ease-ui-out) motion-reduce:transition-none",
		mediaTile:
			"grid size-8 place-items-center rounded-full transition-colors duration-(--duration-base) [&_svg]:size-4",
		text: "min-w-0 flex-1",
		title: "truncate font-medium text-foreground text-sm",
		description: "truncate text-muted-foreground text-xs",
		percent: "shrink-0 font-medium text-2xl text-foreground tabular-nums",
		steps: "flex items-center gap-1.5",
		footer: "flex min-h-8 items-center justify-between gap-3",
		stats: "min-w-0 truncate text-muted-foreground text-xs tabular-nums",
		phase: "font-medium text-foreground",
		actions: "-mr-1 flex shrink-0 items-center gap-0.5",
		bar: "transition-[opacity,filter] duration-(--duration-base)",
	},
	variants: {
		/** `framed` insets the job in a rim with the footer on it; `card` is one surface; `plain` has none. */
		variant: {
			framed: {
				root: "rounded-2xl bg-card p-1",
				content:
					"rounded-[calc(var(--radius-2xl)-0.25rem)] bg-background p-4 shadow-(--surface-shadow)",
				footer: "min-h-11 px-3 pt-1.5 pb-1",
			},
			card: { root: "gap-3 rounded-2xl bg-card p-4" },
			plain: { root: "gap-3" },
		},
		status: {
			queued: { media: "text-muted-foreground", mediaTile: "bg-foreground/[0.06]" },
			running: { media: "text-primary", mediaTile: "bg-primary/12" },
			paused: {
				media: "text-muted-foreground",
				mediaTile: "bg-foreground/[0.06]",
				percent: "text-muted-foreground",
				bar: "opacity-55 grayscale",
			},
			// The ticked tile says it alone once the job is done, so the ring steps back.
			done: {
				media: "text-success-strong",
				mediaTile: "bg-success/15",
				mediaRing: "opacity-0",
			},
			failed: {
				media: "text-destructive-strong",
				mediaTile: "bg-destructive/12",
				percent: "text-destructive-strong",
				stats: "text-destructive-strong",
				phase: "text-destructive-strong",
			},
		},
	},
	defaultVariants: { variant: "framed", status: "running" },
});

// A step is a pill: done ones carry a tick, the live one is tinted with a pulsing dot, the rest wait.
export const downloadStep = tv({
	slots: {
		// Each step after the first carries the line that leads into it, so lines share the slack.
		item: "flex min-w-0 items-center gap-1.5 not-first:flex-1",
		pill: "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2 font-medium text-xs transition-colors duration-(--duration-base) [&_svg]:size-3",
		dot: "relative size-1.5 shrink-0 rounded-full bg-current",
		pulse:
			"absolute -inset-1 rounded-full bg-current opacity-30 motion-safe:animate-ping",
		line: "relative h-px min-w-2 flex-1 overflow-hidden rounded-full bg-foreground/10",
		fill: "absolute inset-0 origin-left bg-foreground/40 transition-transform duration-(--duration-slow) ease-(--ease-ui-out) motion-reduce:transition-none",
	},
	variants: {
		state: {
			done: { pill: "bg-foreground/[0.06] text-foreground", fill: "scale-x-100" },
			current: { pill: "bg-primary/12 text-primary", fill: "scale-x-100" },
			upcoming: { pill: "text-muted-foreground", dot: "opacity-40", fill: "scale-x-0" },
		},
		failed: { true: {}, false: {} },
	},
	compoundVariants: [
		{
			state: "current",
			failed: true,
			class: { pill: "bg-destructive/12 text-destructive-strong" },
		},
	],
	defaultVariants: { state: "upcoming", failed: false },
});

// Narrow cards keep only the live step's name; ticks and dots still show the whole pipeline.
export const downloadStepLabel = tv({
	variants: { current: { true: "truncate", false: "@max-[20rem]:sr-only" } },
});

export type DownloadCardVariant = NonNullable<
	VariantProps<typeof downloadCard>["variant"]
>;
export type DownloadCardStatus = NonNullable<VariantProps<typeof downloadCard>["status"]>;
export type DownloadStepState = NonNullable<VariantProps<typeof downloadStep>["state"]>;
