<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import IconChevronLeft from "@tabler/icons-svelte-runes/icons/chevron-left";
  import IconAlertTriangle from "@tabler/icons-svelte-runes/icons/alert-triangle";
  import IconHistory from "@tabler/icons-svelte-runes/icons/history";
  import IconDots from "@tabler/icons-svelte-runes/icons/dots";
  import IconTrash from "@tabler/icons-svelte-runes/icons/trash";
  import { groupByRecency } from "#lib/chat-groups.js";
  import { inTauri } from "#lib/env.js";
  import { formatDate } from "#lib/format.js";
  import { desktopRunSource } from "#lib/run-source.js";
  import ConfirmDialog from "#lib/components/app/confirm-dialog.svelte";
  import StateView from "#lib/components/app/state-view.svelte";
  import { cost, RunScreen, statusWord, tokens, type AgentActivity, type RunSummary } from "@airlock/ui/components/agents/run-inspector/index.js";
  import { Alert, AlertDescription } from "@airlock/ui/components/ui/alert/index.js";
  import { Badge } from "@airlock/ui/components/ui/badge/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@airlock/ui/components/ui/dropdown-menu/index.js";
  import { ScrollArea } from "@airlock/ui/components/ui/scroll-area/index.js";
  import { Skeleton } from "@airlock/ui/components/ui/skeleton/index.js";
  import { ToggleGroup, ToggleGroupItem } from "@airlock/ui/components/ui/toggle-group/index.js";

  // Decision (product): Activity answers "what did the assistant do, and does anything need me".
  // Runs waiting for an approval sit on top; the rest group by day. Opening one shows every step
  // beside the list, so going through runs never means a page hop and back.
  type Filter = "all" | "waiting" | "failed" | "schedule";
  const TRIGGER = { chat: "Chat", email: "Email", approval: "After your approval", schedule: "Automation", delegate: "Helper" } as const;
  const FAILED = new Set(["failed", "budget", "turns"]);

  let runs = $state<RunSummary[] | null>(null);
  let error = $state<string | null>(null);
  let filter = $state<Filter>("all");
  let shown = $state<AgentActivity | null>(null);
  let confirmClear = $state(false);

  async function load() {
    try {
      runs = await desktopRunSource.list();
      error = null;
    } catch (e) {
      error = e instanceof Error ? e.message : "Runs could not be loaded.";
    }
  }
  onMount(() => {
    if (inTauri()) void load();
  });

  const matches = (r: RunSummary) =>
    filter === "all" ||
    (filter === "waiting" && r.status === "waiting") ||
    (filter === "failed" && FAILED.has(r.status)) ||
    (filter === "schedule" && r.trigger === "schedule");
  const visible = $derived((runs ?? []).filter(matches));
  const waiting = $derived(visible.filter((r) => r.status === "waiting"));
  const groups = $derived(groupByRecency(visible.filter((r) => r.status !== "waiting").map((r) => ({ r, updated_at: Date.parse(r.startedAt) }))));
  const waitingCount = $derived((runs ?? []).filter((r) => r.status === "waiting").length);

  const selectedId = $derived(page.url.searchParams.get("run"));
  const current = $derived(visible.find((r) => r.id === selectedId) ?? visible[0]);
  const select = (id: string) => void goto(`/runs?run=${encodeURIComponent(id)}`, { replace: true });

  const dot = (r: RunSummary) =>
    r.status === "running" ? "bg-info animate-pulse" : r.status === "waiting" ? "bg-warning" : FAILED.has(r.status) ? "bg-destructive" : "bg-success";
  const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const meta = (r: RunSummary) => [statusWord(r.status), tokens(r.usage.input + r.usage.output), cost(r.usage.costUsd)].filter(Boolean).join(" · ");
  const summaryOf = (a: AgentActivity | null) =>
    a ? [statusWord(a.status), tokens(a.stats.tokens), cost(a.usage?.costUsd), a.model?.split("/").pop()].filter(Boolean).join(" · ") : "";
</script>

{#snippet row(r: RunSummary)}
  <button
    type="button"
    aria-current={current?.id === r.id ? "true" : undefined}
    onclick={() => select(r.id)}
    class="flex w-full min-w-0 items-center gap-3 rounded-xl px-2.5 py-2 text-start outline-none transition-colors duration-150 hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring aria-[current=true]:bg-background dark:aria-[current=true]:bg-card"
  >
    <span class="size-2 shrink-0 rounded-full {dot(r)}" aria-hidden="true"></span>
    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
      <span class="flex items-center gap-2">
        <span class="min-w-0 flex-1 truncate text-sm font-medium">{TRIGGER[r.trigger]}</span>
        <span class="shrink-0 text-xs text-muted-foreground tabular-nums">{time(r.startedAt)}</span>
      </span>
      <span class="truncate text-xs text-muted-foreground tabular-nums">{r.error ?? meta(r)}</span>
    </span>
  </button>
{/snippet}

<div class="@container flex h-full flex-col bg-(--sidebar)">
  <header class="flex h-12 shrink-0 items-center gap-3 px-5">
    <h1 class="text-base font-semibold">Activity</h1>
    {#if waitingCount > 0}<Badge size="sm" variant="warning">{waitingCount} need you</Badge>{/if}
  </header>

  {#if !inTauri()}
    <div class="flex flex-1 items-center justify-center p-6"><StateView icon={IconHistory} title="Open the Airlock app to see its activity" /></div>
  {:else if runs !== null && runs.length === 0}
    <div class="mx-3 mb-3 flex flex-1 items-center justify-center rounded-2xl bg-background p-6 dark:bg-card">
      <StateView icon={IconHistory} size="lg" title="No activity yet" description="Each time the assistant works, the run shows here with every step it took: what it searched, read, opened and changed.">
        {#snippet actions()}<Button href="/">Start a chat</Button>{/snippet}
      </StateView>
    </div>
  {:else}
    <div class="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-3 px-3 pb-3 @3xl:grid-cols-[minmax(18rem,22rem)_minmax(0,1fr)]">
      <aside class="min-h-0 flex-col pt-1 {selectedId ? 'hidden @3xl:flex' : 'flex'}" aria-label="Runs">
        <div class="flex items-center gap-2 px-1 pb-3">
          <ScrollArea orientation="horizontal" scrollbar="hidden" maxHeight="none" class="min-w-0 flex-1">
            <ToggleGroup variant="chip" size="sm" label="Show" value={filter} onValueChange={(v) => typeof v === "string" && v && (filter = v as Filter)}>
              <ToggleGroupItem value="all">All</ToggleGroupItem>
              <ToggleGroupItem value="waiting">Needs you</ToggleGroupItem>
              <ToggleGroupItem value="failed">Failed</ToggleGroupItem>
              <ToggleGroupItem value="schedule">Automations</ToggleGroupItem>
            </ToggleGroup>
          </ScrollArea>
          <DropdownMenu>
            <DropdownMenuTrigger>
              {#snippet child({ props })}<Button {...props} size="icon-sm" variant="ghost" aria-label="More"><IconDots size={16} /></Button>{/snippet}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem destructive onclick={() => (confirmClear = true)}><IconTrash size={16} />Clear history</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <ScrollArea maxHeight="100%" scrollbar="hover" class="min-h-0 flex-1">
          <div class="flex flex-col gap-4 px-1 pb-4">
            {#if error}
              <Alert variant="destructive"><IconAlertTriangle size={18} /><AlertDescription>{error} <Button size="sm" variant="secondary" class="mt-2" onclick={load}>Try again</Button></AlertDescription></Alert>
            {:else if runs === null}
              <div class="flex flex-col gap-2" role="status" aria-label="Loading runs">
                {#each [0, 1, 2, 3, 4] as i (i)}<Skeleton class="h-12 rounded-xl" />{/each}
              </div>
            {:else if visible.length === 0}
              <StateView icon={IconHistory} size="sm" title="Nothing here" description="No runs match this filter.">
                {#snippet actions()}<Button size="sm" variant="secondary" onclick={() => (filter = "all")}>Show all</Button>{/snippet}
              </StateView>
            {:else}
              {#if waiting.length > 0}
                <section class="flex flex-col gap-1" aria-label="Needs your OK">
                  <h3 class="flex h-6 items-center px-2.5 text-xs font-medium text-warning-strong">Needs your OK</h3>
                  {#each waiting as r (r.id)}{@render row(r)}{/each}
                </section>
              {/if}
              {#each groups as g (g.label)}
                <section class="flex flex-col gap-1" aria-label={g.label}>
                  <h3 class="flex h-6 items-center px-2.5 text-xs font-medium text-muted-foreground">
                    <span class="flex-1">{g.label}</span><span class="tabular-nums">{g.items.length}</span>
                  </h3>
                  {#each g.items as { r } (r.id)}{@render row(r)}{/each}
                </section>
              {/each}
            {/if}
          </div>
        </ScrollArea>
      </aside>

      <section class="min-h-0 flex-col overflow-hidden rounded-2xl bg-background dark:bg-card {selectedId ? 'flex' : 'hidden @3xl:flex'}" aria-label="Run">
        {#if current}
          {#key current.id}
            <ScrollArea maxHeight="100%" scrollbar="hover" class="min-h-0 flex-1">
              <div class="flex flex-col gap-4 px-6 pt-5 pb-8">
                <header class="flex flex-col gap-1">
                  <Button size="sm" variant="ghost" class="-ms-2 mb-1 w-fit gap-1 @3xl:hidden" onclick={() => goto("/runs", { replace: true })}>
                    <IconChevronLeft size={16} />All runs
                  </Button>
                  <h2 class="text-lg font-semibold tracking-[-0.01em]">{TRIGGER[current.trigger]}, {formatDate(Date.parse(current.startedAt))}</h2>
                  <p class="text-sm text-muted-foreground tabular-nums" aria-live="polite">{summaryOf(shown)}</p>
                </header>
                <RunScreen source={desktopRunSource} runId={current.id} onNavigate={select} onChange={(a) => (shown = a)} />
              </div>
            </ScrollArea>
          {/key}
        {:else if runs === null}
          <div class="flex flex-col gap-3 p-6"><Skeleton class="h-6 w-1/2" /><Skeleton class="h-24 w-full rounded-xl" /></div>
        {/if}
      </section>
    </div>
  {/if}
</div>

<ConfirmDialog
  bind:open={confirmClear}
  title="Clear run history?"
  description="Finished runs and every step they took are deleted. Chats and usage totals stay; a run in progress is kept."
  confirmLabel="Clear history"
  onconfirm={async () => {
    await desktopRunSource.clear?.();
    await load();
  }}
/>
