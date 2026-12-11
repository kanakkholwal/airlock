import { tv, type VariantProps } from "tailwind-variants";
import { anchoredSurface } from "#lib/anchored-surface.js";

// The provider rail lives in the content; its presence switches the panel to two panes. Classes
// stay literal so Tailwind can find them.
const NO_SCROLLBAR = "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

export const modelSelector = tv({
	slots: {
		trigger: [
			"group/model-trigger inline-flex h-8 max-w-full items-center gap-1.5 rounded-lg px-2.5 font-medium text-md text-foreground",
			"outline-none transition-colors duration-(--duration-fast) hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring",
			"data-[popup-open]:bg-foreground/[0.06] data-[state=open]:bg-foreground/[0.06] disabled:pointer-events-none disabled:opacity-50",
			"[&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:text-muted-foreground",
		],
		triggerLabel: "truncate",
		content: [
			anchoredSurface().surface(),
			"group/model-selector w-72 rounded-(--menu-radius) p-1 outline-none",
			"has-[[data-slot=model-selector-providers]]:w-80",
		],
		body: [
			"flex min-w-0 flex-col outline-none",
			"has-[[data-slot=model-selector-providers]]:grid has-[[data-slot=model-selector-providers]]:grid-cols-[auto_minmax(0,1fr)] has-[[data-slot=model-selector-providers]]:gap-1",
		],
		// contain-size keeps the rail from adding height, so it matches the list and scrolls inside.
		rail: [
			"flex w-10 flex-col items-center gap-0.5 overflow-y-auto overscroll-contain rounded-[calc(var(--menu-radius)-4px)] p-1 contain-size",
			NO_SCROLLBAR,
		],
		railItem: [
			"grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground outline-none",
			"transition-[color,background-color,box-shadow] duration-(--duration-fast) hover:text-foreground",
			"focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4.5",
			"aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-(--button-shadow) dark:aria-selected:bg-foreground/[0.1]",
		],
		pane: "flex min-w-0 flex-col",
		header: "flex h-8 items-center gap-2 px-2 font-medium text-muted-foreground text-xs",
		label: "flex h-8 items-center px-2 font-medium text-muted-foreground text-xs",
		search: "ml-auto flex min-w-0 items-center gap-1.5 [&>svg]:size-3.5 [&>svg]:shrink-0",
		searchInput: [
			"w-24 min-w-0 bg-transparent text-right text-foreground text-xs outline-none placeholder:text-muted-foreground",
			"transition-[width] duration-(--duration-fast) focus:w-36 focus:text-left motion-reduce:transition-none",
		],
		list: [
			"flex max-h-80 flex-col gap-px overflow-y-auto overscroll-contain scroll-py-1 outline-none",
			// Beside the rail the list holds five 32px rows, so switching providers never resizes the panel.
			"group-has-[[data-slot=model-selector-providers]]/model-selector:h-[10.25rem]",
			NO_SCROLLBAR,
		],
		group:
			"[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group-heading]]:text-xs [&_[data-command-group-heading]]:px-2 [&_[data-command-group-heading]]:py-1.5 [&_[data-command-group-heading]]:font-medium [&_[data-command-group-heading]]:text-muted-foreground [&_[data-command-group-heading]]:text-xs",
		item: [
			"relative flex w-full cursor-default select-none items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-md text-foreground outline-none",
			"aria-selected:bg-foreground/[0.06] dark:aria-selected:bg-foreground/[0.08] active:bg-foreground/[0.08]",
			// The chosen model keeps a faint tint and a heavier name, so it reads without the mark.
			"data-[checked]:bg-foreground/[0.04] dark:data-[checked]:bg-foreground/[0.06] data-[checked]:aria-selected:bg-foreground/[0.08] dark:data-[checked]:aria-selected:bg-foreground/[0.1]",
			"aria-disabled:pointer-events-none aria-disabled:opacity-50",
			"[&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground",
		],
		itemIcon: "flex size-4 shrink-0 text-muted-foreground [&>svg]:size-4",
		itemText: "flex min-w-0 flex-1 flex-col",
		itemName:
			"flex min-w-0 items-center gap-1.5 truncate group-data-[checked]/item:font-medium",
		itemDescription: "truncate text-muted-foreground text-xs",
		// A check in the single list, a radio dot beside the rail (the screenshots' two idioms).
		check: [
			"size-4 shrink-0 text-primary opacity-0 group-data-[checked]/item:opacity-100",
			"group-has-[[data-slot=model-selector-providers]]/model-selector:hidden",
		],
		radio: [
			"hidden size-4 shrink-0 rounded-full border border-foreground/20 group-has-[[data-slot=model-selector-providers]]/model-selector:block",
			"group-data-[checked]/item:border-[5px] group-data-[checked]/item:border-primary",
		],
		separator:
			"-mx-1 my-1 h-[0.5px] shrink-0 bg-foreground/[0.06] dark:bg-foreground/[0.08]",
		empty: "px-2 py-6 text-center text-muted-foreground text-xs",
		sub: [anchoredSurface().surface(), "w-64 rounded-(--menu-radius) p-1 outline-none"],
		subValue: "ml-auto text-muted-foreground text-xs",
		subChevron: "size-3.5 shrink-0 text-muted-foreground",
		effortNote: "px-2 pt-1.5 pb-1 text-muted-foreground text-xs leading-relaxed",
	},
	variants: {
		/** `framed` sets the rail on the rim and the list on a raised body; `plain` is one surface. */
		variant: {
			framed: {
				rail: "bg-transparent",
				pane: "rounded-[calc(var(--menu-radius)-4px)] bg-background p-1 shadow-(--button-shadow) dark:bg-foreground/[0.04]",
			},
			plain: { rail: "bg-foreground/[0.04] dark:bg-foreground/[0.06]" },
		},
	},
	defaultVariants: { variant: "plain" },
});

export type ModelSelectorVariant = NonNullable<
	VariantProps<typeof modelSelector>["variant"]
>;

export const modelSelectorEffort = tv({
	slots: {
		trigger: "",
		panel: "outline-none",
		header: "flex items-baseline gap-1.5 text-muted-foreground text-xs",
		value: "font-medium text-foreground",
		ends: "flex justify-between text-muted-foreground text-xs",
		track:
			"w-full [&_[data-slot=slider-thumb]]:w-6 [&_[data-slot=slider-thumb]]:rounded-lg [&_[data-slot=slider-thumb]]:bg-background [&_[data-slot=slider-thumb]]:shadow-sm [&_[data-slot=slider-thumb]]:before:hidden",
		notches:
			"pointer-events-none absolute inset-x-3 inset-y-0 flex items-center justify-between",
		notch: "h-3.5 w-0.5 rounded-full bg-foreground/25",
	},
	variants: {
		/** `list` is a menu row opening named levels beside the panel; `slider` a pill on the chosen
		 * model opening a Faster to Smarter notched track. */
		variant: {
			list: {
				panel: [anchoredSurface().surface(), "w-64 rounded-(--menu-radius) p-1"],
			},
			slider: {
				trigger: [
					"inline-flex h-6 items-center gap-1 rounded-full bg-foreground/[0.06] px-2 font-medium text-foreground text-xs outline-none",
					"transition-colors duration-(--duration-fast) hover:bg-foreground/[0.1] focus-visible:ring-2 focus-visible:ring-ring",
					"data-[popup-open]:bg-foreground/[0.1] data-[state=open]:bg-foreground/[0.1] [&>svg]:size-3",
				],
				panel: [
					anchoredSurface().surface(),
					"flex w-64 flex-col gap-1.5 rounded-(--menu-radius) p-3",
				],
			},
		},
	},
	defaultVariants: { variant: "list" },
});

export type ModelSelectorEffortVariant = NonNullable<
	VariantProps<typeof modelSelectorEffort>["variant"]
>;
