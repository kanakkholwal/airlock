<script lang="ts">
  import { Avatar, AvatarFallback } from "@airlock/ui/components/ui/avatar/index.js";
  import { initials, preview, titleOf } from "./format";
  import Time from "./Time.svelte";
  import type { AgentSummary } from "./types";

  let { agent, href, active = false }: { agent: AgentSummary; href: string; active?: boolean } = $props();
</script>

<a
  {href}
  aria-current={active ? "page" : undefined}
  class="flex min-h-12 items-center gap-2.5 rounded-xl px-2 py-1.5 outline-none transition-[background-color,scale] duration-150 ease-(--ease-out) focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98] motion-reduce:transition-none {active
    ? 'bg-accent'
    : 'hover:bg-accent/60'}"
>
  <Avatar class="size-8 shrink-0">
    <AvatarFallback class="font-heading font-medium text-xs">{initials(agent.name)}</AvatarFallback>
  </Avatar>
  <div class="min-w-0 flex-1">
    <div class="flex items-baseline justify-between gap-3">
      <span class="truncate font-medium text-[0.8125rem]">{titleOf(agent.name)}</span>
      <Time iso={agent.lastAt ?? agent.createdAt} class="shrink-0 text-[0.6875rem] text-muted-foreground" />
    </div>
    <p class="line-clamp-1 text-muted-foreground text-xs">{preview(agent)}</p>
  </div>
</a>
