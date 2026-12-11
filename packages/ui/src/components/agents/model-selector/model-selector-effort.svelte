<script lang="ts" generics="T extends string = string">
import { Command as CommandPrimitive } from "bits-ui";
import Badge from "#lib/components/ui/badge/badge.svelte";
import { cn } from "#lib/cn.js";
import Popover from "#lib/components/ui/popover/popover.svelte";
import PopoverContent from "#lib/components/ui/popover/popover-content.svelte";
import PopoverTrigger from "#lib/components/ui/popover/popover-trigger.svelte";
import Slider from "#lib/components/ui/slider/slider.svelte";
import { levelIndex, type ModelSelectorEffortLevel } from "./selector";
import { type ModelSelectorEffortVariant, modelSelectorEffort } from "./variants";
import { getModelSelector, subRow } from "./context";
import ModelSelectorSub from "./model-selector-sub.svelte";

/** How hard the chosen model thinks, as named levels or a notched track. */
let {
	levels,
	value = $bindable(),
	onValueChange,
	variant = "list",
	label = "Effort",
	description,
	lowLabel = "Faster",
	highLabel = "Smarter",
	class: classProp,
}: {
	levels: readonly ModelSelectorEffortLevel<T>[];
	value?: T;
	onValueChange?: (value: T) => void;
	/** `list` is a row in the single list; `slider` a pill inside the chosen ModelSelectorItem. */
	variant?: ModelSelectorEffortVariant;
	label?: string;
	/** A line above the levels in the list panel. */
	description?: string;
	lowLabel?: string;
	highLabel?: string;
	class?: string;
} = $props();

const ctx = getModelSelector("ModelSelectorEffort");
const id = $props.id();
const row = subRow(ctx, id);
let anchor = $state<HTMLElement | null>(null);
const styles = $derived(modelSelectorEffort({ variant }));
const index = $derived(levelIndex(levels, value ?? levels[0]?.value ?? ""));
const chosen = $derived(levels[index]);

function pick(level: ModelSelectorEffortLevel<T>) {
	value = level.value;
	onValueChange?.(level.value);
}
const stop = (event: Event) => event.stopPropagation();
</script>

{#if variant === "slider"}
	<Popover>
		<PopoverTrigger
			data-slot="model-selector-effort"
			data-variant="slider"
			aria-label={`${label}: ${chosen?.label ?? ""}`}
			class={cn(styles.trigger(), classProp)}
			onclick={stop}
			onpointerdown={stop}
			onkeydown={(event: KeyboardEvent) => event.key !== "Escape" && stop(event)}
		>
			{chosen?.label}
			<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="m6 9 6 6 6-6" />
			</svg>
		</PopoverTrigger>
		<PopoverContent side="bottom" align="end" sideOffset={6} class={styles.panel()}>
			<div class={styles.header()}>
				<span>{label}</span>
				<span class={styles.value()}>{chosen?.label}</span>
			</div>
			<div class={styles.ends()}>
				<span>{lowLabel}</span>
				<span>{highLabel}</span>
			</div>
			<div class="relative">
				<Slider
					variant="track"
					size="sm"
					orientation="horizontal"
					{label}
					min={0}
					max={Math.max(0, levels.length - 1)}
					step={1}
					bind:value={
						() => index,
						(next) => {
							const level = levels[Array.isArray(next) ? (next[0] ?? 0) : next];
							if (level) pick(level);
						}
					}
					class={styles.track()}
				/>
				<span aria-hidden="true" class={styles.notches()}>
					{#each levels as level (level.value)}
						<span class={styles.notch()}></span>
					{/each}
				</span>
			</div>
		</PopoverContent>
	</Popover>
{:else}
	<CommandPrimitive.Item
		bind:ref={anchor}
		value={`effort:${id}`}
		keywords={[label]}
		data-slot="model-selector-effort"
		data-variant="list"
		aria-haspopup="dialog"
		aria-expanded={ctx.sub === id}
		onSelect={row.toggle}
		onpointerenter={row.enter}
		onpointerleave={row.leave}
		class={cn(ctx.styles.item(), classProp)}
	>
		<span class="flex-1">{label}</span>
		<span class={ctx.styles.subValue()}>{chosen?.label}</span>
		<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class={ctx.styles.subChevron()}>
			<path d="m9 6 6 6-6 6" />
		</svg>
	</CommandPrimitive.Item>
	<ModelSelectorSub open={ctx.sub === id} onOpenChange={row.set} {anchor} {label} class={styles.panel()}>
		{#if description}
			<p class={ctx.styles.effortNote()}>{description}</p>
		{/if}
		<CommandPrimitive.List aria-label={label}>
			{#each levels as level (level.value)}
				<CommandPrimitive.Item
					value={level.value}
					data-label={level.label}
					data-checked={level.value === chosen?.value ? "" : undefined}
					aria-checked={level.value === chosen?.value}
					onSelect={() => {
						pick(level);
						row.set(false);
					}}
					class={cn(ctx.styles.item(), "group/item")}
				>
					<span class={ctx.styles.itemName()}>
						<span>{level.label}</span>
						{#if level.badge}
							<Badge size="sm" variant={level.tone === "warning" ? "warning" : "secondary"}>
								{#if level.tone === "warning"}
									<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
										<path d="M12 9v4m0 3.5h.01M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
									</svg>
								{/if}
								{level.badge}
							</Badge>
						{/if}
					</span>
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class={cn(ctx.styles.check(), "ml-auto")}>
						<path d="M5 12.5 10 17l9-10" />
					</svg>
				</CommandPrimitive.Item>
			{/each}
		</CommandPrimitive.List>
	</ModelSelectorSub>
{/if}
