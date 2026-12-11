<script lang="ts">
  import { Avatar, AvatarFallback } from "@airlock/ui/components/ui/avatar/index.js";
  import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@airlock/ui/components/ui/dropdown-menu/index.js";
  import { Progress } from "@airlock/ui/components/ui/progress/index.js";
  import { SearchInput } from "@airlock/ui/components/ui/search-input/index.js";
  import IconChartBar from "@tabler/icons-svelte-runes/icons/chart-bar";
  import IconHome from "@tabler/icons-svelte-runes/icons/home";
  import IconEdit from "@tabler/icons-svelte-runes/icons/edit";
  import AgentRow from "./AgentRow.svelte";
  import { initials } from "./format";
  import { gettingStarted } from "./progress";
  import { signOut } from "./session";
  import type { AgentSummary } from "./types";

  /* Decision (product): agents are the chat list, so the list never leaves the screen. Two groups
     only, because those are the two things that differ (runs on a schedule, or only when asked).
     Primary colour is kept off the sidebar entirely; the main action lives in the panel. */

  let {
    agents,
    user,
    pathname,
    selected,
  }: { agents: AgentSummary[]; user: { name: string; email: string } | null; pathname: string; selected?: string } = $props();

  let query = $state("");
  const needle = $derived(query.trim().toLowerCase());
  const matches = $derived(
    needle ? agents.filter((a) => `${a.name} ${a.description ?? ""} ${a.instructions}`.toLowerCase().includes(needle)) : agents,
  );
  const groups = $derived(
    needle
      ? [{ label: "Results", items: matches }]
      : [
          { label: "Scheduled", items: matches.filter((a) => a.schedule) },
          { label: "Agents", items: matches.filter((a) => !a.schedule) },
        ].filter((g) => g.items.length),
  );
  const progress = $derived(gettingStarted(agents));
  const NAV = [
    { href: "/app/new", label: "New agent", icon: IconEdit },
    { href: "/app", label: "Home", icon: IconHome },
    { href: "/app/usage", label: "Usage", icon: IconChartBar },
  ];
</script>

<div class="flex h-full min-h-0 flex-col gap-2 px-2.5 pt-3 pb-2.5">
  <a href="/app" class="flex items-center gap-2.5 rounded-xl px-1.5 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring">
    <span class="grid size-6 place-items-center rounded-md bg-foreground font-semibold font-heading text-background text-xs" aria-hidden="true">A</span>
    <span class="font-semibold font-heading text-sm">Airlock Cloud</span>
  </a>

  <SearchInput bind:value={query} placeholder="Search agents" label="Search agents" />

  <nav aria-label="Workspace" class="flex flex-col gap-0.5">
    {#each NAV as item (item.href)}
      {@const active = pathname === item.href}
      <a
        href={item.href}
        aria-current={active ? "page" : undefined}
        class="flex min-h-8 items-center gap-2 rounded-lg px-2 text-[0.8125rem] outline-none transition-[background-color,scale] duration-150 ease-(--ease-out) focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98] motion-reduce:transition-none {active
          ? 'bg-accent font-medium'
          : 'hover:bg-accent/60'}"
      >
        <item.icon size={16} />{item.label}
      </a>
    {/each}
  </nav>

  <div class="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 [scrollbar-gutter:stable]">
    {#if agents.length === 0}
      <p class="px-3 pt-4 text-muted-foreground text-sm text-pretty">Your agents will show up here once you build one.</p>
    {:else if groups.length === 0}
      <p class="px-3 pt-4 text-muted-foreground text-sm text-pretty">Nothing matches “{query}”.</p>
    {:else}
      {#each groups as group (group.label)}
        <section class="pb-2" aria-label={group.label}>
          <h2 class="px-2 pt-1 pb-1 font-medium text-[0.6875rem] text-muted-foreground">{group.label}</h2>
          <ul class="flex flex-col gap-0.5">
            {#each group.items as agent (agent.name)}
              <li><AgentRow {agent} href="/app/chats/{encodeURIComponent(agent.name)}" active={agent.name === selected} /></li>
            {/each}
          </ul>
        </section>
      {/each}
    {/if}
  </div>

  {#if progress.next}
    <a
      href={progress.next.href}
      class="flex flex-col gap-1.5 rounded-xl bg-background p-2.5 outline-none transition-[scale] duration-150 ease-(--ease-out) focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98] motion-reduce:transition-none"
    >
      <div class="flex items-baseline justify-between gap-3">
        <span class="font-medium text-xs">Getting started</span>
        <span class="text-[0.6875rem] text-muted-foreground tabular-nums">{progress.done} of {progress.steps.length}</span>
      </div>
      <Progress value={(progress.done / progress.steps.length) * 100} size="sm" />
      <span class="text-[0.6875rem] text-muted-foreground">Next: {progress.next.label}</span>
    </a>
  {/if}

  {#if user}
    <DropdownMenu>
      <DropdownMenuTrigger>
        {#snippet child({ props })}
          <button
            {...props}
            type="button"
            class="flex min-h-10 w-full items-center gap-2 rounded-lg px-1.5 text-left outline-none transition-[background-color] duration-150 hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Avatar class="size-7"><AvatarFallback class="font-heading font-medium text-xs">{initials(user.name)}</AvatarFallback></Avatar>
            <span class="min-w-0 flex-1">
              <span class="block truncate font-medium text-xs">{user.name}</span>
              <span class="block truncate text-[0.6875rem] text-muted-foreground">{user.email}</span>
            </span>
          </button>
        {/snippet}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top">
        <DropdownMenuItem onclick={signOut}>Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  {/if}
</div>
