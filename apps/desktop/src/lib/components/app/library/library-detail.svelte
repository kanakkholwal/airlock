<script lang="ts">
  import IconCopy from "@tabler/icons-svelte-runes/icons/copy";
  import IconAlertTriangle from "@tabler/icons-svelte-runes/icons/alert-triangle";
  import IconLock from "@tabler/icons-svelte-runes/icons/lock";
  import IconLockOpen from "@tabler/icons-svelte-runes/icons/lock-open";
  import IconWand from "@tabler/icons-svelte-runes/icons/wand";
  import IconPlayerStop from "@tabler/icons-svelte-runes/icons/player-stop";
  import type { Artifact, Job } from "../../../../bindings";
  import { formatDate } from "#lib/format.js";
  import { hasText, library } from "#lib/library.svelte.js";
  import DetailHeader from "#lib/components/app/models/detail-header.svelte";
  import SplitAction from "#lib/components/app/split-action.svelte";
  import StateView from "#lib/components/app/state-view.svelte";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { Progress } from "@airlock/ui/components/ui/progress/index.js";
  import { Skeleton } from "@airlock/ui/components/ui/skeleton/index.js";
  import { ToggleGroup, ToggleGroupItem } from "@airlock/ui/components/ui/toggle-group/index.js";
  import { kindIcon, kindName } from "./kinds";

  // Decision (product): opening an item shows its whole text right away (no dialog), with the two
  // things you decide about it: whether it may ever leave this computer, and what to make of it.
  let { item }: { item: Artifact } = $props();

  let text = $state<string | null>(null);
  let loading = $state(true);
  let copied = $state(false);
  // Keyed by the parent, so this runs once per opened item.
  $effect(() => {
    if (!hasText(item.kind)) {
      loading = false;
      return;
    }
    void library.text(item.id).then((t) => {
      text = t;
      loading = false;
    });
  });

  const job = $derived(library.jobFor(item.id));
  const stopped = $derived(library.lastJobFor(item.id));
  const canSummarize = $derived(hasText(item.kind) && item.kind !== "summary" && !job);
  const stateLabel = (j: Job) => (j.state === "failed" ? "Failed" : j.state === "cancelled" ? "Stopped" : "Interrupted");

  async function copy() {
    if (!text) return;
    await navigator.clipboard.writeText(text);
    copied = true;
    setTimeout(() => (copied = false), 1600);
  }
</script>

<DetailHeader title={item.title} icon={kindIcon(item.kind)}>
  {#snippet byline()}<span class="truncate">{kindName(item.kind)} · {formatDate(item.created_ms)}</span>{/snippet}
  {#snippet actions()}
    {#if job}
      <Button size="sm" variant="secondary" class="gap-1.5" onclick={() => library.cancel(job.id)}><IconPlayerStop size={16} />Stop</Button>
    {:else if canSummarize}
      <SplitAction
        onclick={() => library.summarize(item.id)}
        items={text ? [{ label: copied ? "Copied" : "Copy text", icon: IconCopy, onselect: copy }] : []}
      >
        <IconWand size={16} />Summarize
      </SplitAction>
    {:else if text}
      <Button size="sm" variant="secondary" class="gap-1.5" onclick={copy}><IconCopy size={16} />{copied ? "Copied" : "Copy text"}</Button>
    {/if}
  {/snippet}
</DetailHeader>

<div class="flex flex-col gap-5 px-6 pt-5 pb-8">
  <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted px-3.5 py-2.5">
    <p class="flex min-w-0 items-center gap-2 text-sm">
      {#if item.privacy === "shareable"}
        <IconLockOpen size={16} class="shrink-0 text-warning-strong" />Online models can be given this when you allow it.
      {:else}
        <IconLock size={16} class="shrink-0 text-muted-foreground" />Only local models can read this.
      {/if}
    </p>
    <ToggleGroup
      variant="segmented"
      size="sm"
      label="Who can read this"
      value={item.privacy}
      onValueChange={(v) => {
        if (v === "local_only" || v === "shareable") void library.setPrivacy(item.id, v);
      }}
    >
      <ToggleGroupItem value="local_only">Private</ToggleGroupItem>
      <ToggleGroupItem value="shareable">Shareable</ToggleGroupItem>
    </ToggleGroup>
  </div>

  {#if job}
    <Progress value={job.percent} indeterminate={job.state === "queued"} size="sm" label={job.step} helper={job.step} />
  {:else if stopped}
    <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-destructive/8 px-3.5 py-2.5 text-sm">
      <span class="flex min-w-0 items-center gap-1.5 text-destructive-strong">
        <IconAlertTriangle size={16} class="shrink-0" />{stateLabel(stopped)}{stopped.error ? `: ${stopped.error}` : ""}
      </span>
      <span class="flex gap-1">
        <Button size="sm" variant="secondary" onclick={() => library.retry(stopped.id)}>Try again</Button>
        <Button size="sm" variant="ghost" onclick={() => library.clearJob(stopped.id)}>Dismiss</Button>
      </span>
    </div>
  {/if}

  {#if loading}
    <div class="flex flex-col gap-2.5" role="status" aria-label="Loading text">
      <Skeleton class="h-4 w-full" />
      <Skeleton class="h-4 w-11/12" />
      <Skeleton class="h-4 w-4/5" />
      <Skeleton class="h-4 w-2/3" />
    </div>
  {:else if text}
    <article class="max-w-prose text-sm leading-relaxed text-pretty whitespace-pre-wrap">{text}</article>
  {:else}
    <StateView icon={kindIcon(item.kind)} size="sm" title="No text to show" description={hasText(item.kind) ? "This item has no words yet." : "This kind of item has no text."} />
  {/if}

  <p class="text-xs text-muted-foreground">Made by {item.source}</p>
</div>
