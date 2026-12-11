<script lang="ts">
  import IconMicrophone from "@tabler/icons-svelte-runes/icons/microphone";
  import IconStar from "@tabler/icons-svelte-runes/icons/star";
  import IconTrash from "@tabler/icons-svelte-runes/icons/trash";
  import IconStarFilled from "@tabler/icons-svelte-runes/icons/star-filled";
  import { speech } from "#lib/speech.svelte.js";
  import {
    TranscriptRow,
    TranscriptRowActions,
    TranscriptRowCopy,
    TranscriptRowHeader,
    TranscriptRowTitle,
  } from "@airlock/ui/components/agents/transcript-row/index.js";
  import ConfirmDialog from "#lib/components/app/confirm-dialog.svelte";
  import TranscriptView from "#lib/components/app/transcript-view.svelte";
  import StateView from "#lib/components/app/state-view.svelte";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { Skeleton } from "@airlock/ui/components/ui/skeleton/index.js";

  // Decision (product): history exists so a dictation is never lost when the paste goes to the
  // wrong place. Copy is the main action; starring keeps a line you want to find again.
  let deletingId = $state<number | null>(null);
  let deleteOpen = $state(false);

  // Timestamps are seconds since the epoch.
  const when = (seconds: number) =>
    new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(seconds * 1000));
  const textOf = (e: (typeof speech.history)[number]) => e.post_processed_text || e.transcription_text;
</script>

{#if !speech.historyLoaded}
  <div class="flex flex-col gap-3" role="status" aria-label="Loading history">
    {#each [0, 1, 2] as i (i)}
      <div class="flex flex-col gap-2.5 rounded-2xl bg-muted/60 p-4 dark:bg-muted/40">
        <Skeleton class="h-3.5 w-32" />
        <Skeleton class="h-4 w-full" />
        <Skeleton class="h-4 w-2/3" />
      </div>
    {/each}
  </div>
{:else if speech.history.length === 0}
  <StateView
    icon={IconMicrophone}
    title="No dictations yet" description="Hold your shortcut and speak."
    variant="card"
  />
{:else}
  <ul class="flex flex-col gap-3">
    {#each speech.history as e (e.id)}
      <TranscriptRow>
        <TranscriptRowHeader>
          <TranscriptRowTitle>{when(e.timestamp)}</TranscriptRowTitle>
          <TranscriptRowActions>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-pressed={e.saved}
              aria-label={e.saved ? "Remove star" : "Star this dictation"}
              onclick={() => speech.toggleSaved(e.id)}
            >
              {#if e.saved}<IconStarFilled size={16} class="text-warning-strong" />{:else}<IconStar size={16} />{/if}
            </Button>
            <TranscriptRowCopy text={textOf(e)} />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Delete this dictation"
              onclick={() => {
                deletingId = e.id;
                deleteOpen = true;
              }}
            >
              <IconTrash size={16} />
            </Button>
          </TranscriptRowActions>
        </TranscriptRowHeader>
        <TranscriptView entry={e} />
      </TranscriptRow>
    {/each}
  </ul>
  {#if speech.hasMoreHistory}
    <div><Button variant="secondary" onclick={() => speech.loadHistory()}>Load older</Button></div>
  {/if}
{/if}

<ConfirmDialog
  bind:open={deleteOpen}
  title="Delete this dictation?"
  description="The text and its recording are removed from this computer. This cannot be undone."
  onconfirm={async () => {
    if (deletingId !== null) await speech.removeEntry(deletingId);
  }}
/>
