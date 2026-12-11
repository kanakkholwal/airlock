<script lang="ts">
  import IconChartDonut from "@tabler/icons-svelte-runes/icons/chart-donut";
  import { chat } from "#lib/chat.svelte.js";
  import { llm } from "#lib/llm.svelte.js";
  import { formatTokens } from "@airlock/ui/components/agents/context-meter/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { Popover, PopoverContent, PopoverTrigger } from "@airlock/ui/components/ui/popover/index.js";

  // Decision (product): the context meter answers "will this chat keep working?" and the speed
  // numbers answer "is it fast enough?". The trigger is a bare percentage until the chat gets
  // long. Every number shows a dash until it has been measured.
  const stats = $derived(chat.stats);
  const limit = $derived(llm.contextTokens);
  const percent = $derived(stats.contextTokens === null ? null : Math.round((stats.contextTokens / limit) * 100));
  const dash = "-";
  const left = $derived(stats.contextTokens === null ? limit : Math.max(0, limit - stats.contextTokens));
  const share = (n: number | null) => (n ? Math.min(100, (n / limit) * 100) : 0);
  const rows = $derived([
    { label: "Speed", value: stats.lastTokensPerSecond === null ? dash : `${stats.lastTokensPerSecond.toFixed(0)} tok/s` },
    { label: "Average", value: stats.averageTokensPerSecond === null ? dash : `${stats.averageTokensPerSecond.toFixed(0)} tok/s` },
    { label: "First token", value: stats.lastFirstTokenMs === null ? dash : `${(stats.lastFirstTokenMs / 1000).toFixed(1)} s` },
    { label: "Replies", value: String(stats.replies) },
    { label: "Written", value: `${formatTokens(stats.totalCompletionTokens)} tokens` },
  ]);
</script>

<Popover>
  <PopoverTrigger>
    {#snippet child({ props })}
      <Button
        {...props}
        variant="ghost"
        size="sm"
        aria-label="Context and speed"
        class="gap-1.5 {percent !== null && percent >= 70 ? 'text-warning-strong' : 'text-muted-foreground'}"
      >
        <IconChartDonut size={16} />
        <span class="tabular-nums">{percent === null ? "Context" : `${percent}%`}</span>
      </Button>
    {/snippet}
  </PopoverTrigger>
  <PopoverContent align="end" side="bottom" class="flex w-72 flex-col gap-4 p-4">
    <div class="flex flex-col gap-2.5">
      <div class="flex items-baseline justify-between gap-3">
        <span class="text-sm font-medium">Context</span>
        <span class="text-xs text-muted-foreground tabular-nums">
          {stats.contextTokens === null ? "Not measured yet" : `${formatTokens(stats.contextTokens)} of ${formatTokens(limit)} tokens`}
        </span>
      </div>
      <!-- Conversation then the last reply, against everything the model can read at once. -->
      <div class="flex h-1.5 w-full overflow-hidden rounded-full bg-foreground/[0.08]" role="img" aria-label={`${percent ?? 0}% of the context used`}>
        <span class="h-full bg-(--chart-1)" style:width="{share(stats.lastPromptTokens)}%"></span>
        <span class="h-full bg-(--chart-2)" style:width="{share(stats.lastCompletionTokens)}%"></span>
      </div>
      <p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
        <span class="flex items-center gap-1.5"><span class="size-1.5 rounded-full bg-(--chart-1)"></span>Chat {formatTokens(stats.lastPromptTokens ?? 0)}</span>
        <span class="flex items-center gap-1.5"><span class="size-1.5 rounded-full bg-(--chart-2)"></span>Last reply {formatTokens(stats.lastCompletionTokens ?? 0)}</span>
        <span class="ms-auto">{formatTokens(left)} left</span>
      </p>
    </div>

    <dl class="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-border pt-3 text-sm">
      {#each rows as r (r.label)}
        <div class="flex items-baseline justify-between gap-2 {r.label === 'Written' ? 'col-span-2' : ''}">
          <dt class="text-muted-foreground">{r.label}</dt>
          <dd class="font-medium tabular-nums">{r.value}</dd>
        </div>
      {/each}
    </dl>
  </PopoverContent>
</Popover>
