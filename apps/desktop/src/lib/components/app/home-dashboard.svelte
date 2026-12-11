<script lang="ts">
  import type { Component } from "svelte";
  import { onMount } from "svelte";
  import IconChevronRight from "@tabler/icons-svelte-runes/icons/chevron-right";
  import IconBolt from "@tabler/icons-svelte-runes/icons/bolt";
  import IconCpu from "@tabler/icons-svelte-runes/icons/cpu";
  import IconFolders from "@tabler/icons-svelte-runes/icons/folders";
  import IconWorld from "@tabler/icons-svelte-runes/icons/world";
  import IconMicrophone from "@tabler/icons-svelte-runes/icons/microphone";
  import IconUpload from "@tabler/icons-svelte-runes/icons/upload";
  import { automations } from "#lib/automations.svelte.js";
  import { inTauri } from "#lib/env.js";
  import { homeUsage, type HomeUsage } from "#lib/home-usage.js";
  import { llm } from "#lib/llm.svelte.js";
  import { dictation } from "#lib/settings.svelte.js";
  import { desktopUsageSource } from "#lib/usage-source.js";
  import { compact, usd } from "@airlock/ui/components/agents/usage/index.js";
  import { GithubCalendar } from "@airlock/ui/components/blocks/github-calendar/index.js";

  // Decision (product): under the composer, the home page answers "what else can this do" with
  // real next steps (each card says something true about this computer), then "is it paying off"
  // with what running locally saved. The usage card stays hidden until there is usage to show.
  let usage = $state<HomeUsage | null>(null);

  onMount(() => {
    if (!inTauri()) return;
    void dictation.load();
    void automations.init();
    void desktopUsageSource
      .summary(90)
      .then((s) => (usage = s.totals.calls > 0 ? homeUsage(s) : null))
      .catch(() => (usage = null));
  });

  const keys = (s: string | null) =>
    (s ?? "").split("+").filter(Boolean).map((k) => (k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1))).join("+");
  // Sub-cent savings read as noise ("$0.0018"), so they round to "under a cent".
  const money = (n: number) => (n > 0 && n < 0.01 ? "<$0.01" : usd(n));
  const on = $derived(automations.items.filter((a) => a.enabled).length);

  type Action = { href: string; title: string; detail: string; icon: Component<{ size?: number }> };
  const actions = $derived<Action[]>([
    {
      href: "/dictation",
      title: "Dictate anywhere",
      detail: dictation.shortcut ? `Hold ${keys(dictation.shortcut)} in any app and speak.` : "Talk instead of typing, in any app.",
      icon: IconMicrophone,
    },
    { href: "/dictation?tab=files", title: "Transcribe a file", detail: "Audio or video to text, on this computer.", icon: IconUpload },
    {
      href: "/automations",
      title: "Automate a routine",
      detail: on > 0 ? `${on} running on a schedule.` : "Summaries and prompts on a schedule.",
      icon: IconBolt,
    },
    { href: "/library", title: "Open your library", detail: "Notes, recordings and summaries. Private by default.", icon: IconFolders },
    {
      href: "/models",
      title: "Try another model",
      detail: llm.downloaded.length > 0 ? `${llm.downloaded.length} on this computer. Find more on Hugging Face.` : "Pick one that fits this computer.",
      icon: IconCpu,
    },
    { href: "/settings?tab=connections", title: "Add web tools", detail: "Let the assistant search the web and read pages.", icon: IconWorld },
  ]);
</script>

<div class="flex flex-col gap-10 pt-4">
  <section class="flex flex-col gap-2" aria-label="Do more with Airlock">
    <h2 class="px-3 text-xs font-medium text-muted-foreground">Do more with Airlock</h2>
    <div class="grid gap-x-2 gap-y-0.5 sm:grid-cols-2 lg:grid-cols-3">
      {#each actions as a (a.href)}
        <a
          href={a.href}
          title={a.detail}
          class="flex min-w-0 items-center gap-3 rounded-xl px-3 py-2.5 outline-none transition-colors duration-150 hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-foreground/[0.05] text-muted-foreground"><a.icon size={16} /></span>
          <span class="flex min-w-0 flex-col">
            <span class="truncate text-sm font-medium">{a.title}</span>
            <span class="truncate text-xs text-muted-foreground">{a.detail}</span>
          </span>
        </a>
      {/each}
    </div>
  </section>

  {#if usage}
    <section class="flex flex-col gap-3 px-3" aria-label="Last 30 days">
      <header class="flex items-baseline justify-between gap-3">
        <h2 class="text-xs font-medium text-muted-foreground">Last 30 days</h2>
        <a
          href="/usage"
          class="inline-flex items-center gap-0.5 rounded text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >See full usage <IconChevronRight size={14} /></a>
      </header>
      <p class="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm tabular-nums">
        <span class="flex items-baseline gap-1.5">
          <span class="text-lg font-semibold tracking-[-0.01em]">{money(usage.saved)}</span>
          <span class="text-muted-foreground">saved locally</span>
          {#if usage.savedTrend !== null}
            <span class="text-xs {usage.savedTrend >= 0 ? 'text-success-strong' : 'text-muted-foreground'}">{usage.savedTrend >= 0 ? "+" : ""}{usage.savedTrend.toFixed(0)}%</span>
          {/if}
        </span>
        <span><span class="font-medium">{compact(usage.tokens)}</span> <span class="text-muted-foreground">tokens</span></span>
        <span><span class="font-medium">{compact(usage.calls)}</span> <span class="text-muted-foreground">calls</span></span>
        <span><span class="font-medium">{usage.localShare}%</span> <span class="text-muted-foreground">on this computer</span></span>
        {#if usage.streak > 1}<span><span class="font-medium">{usage.streak}-day</span> <span class="text-muted-foreground">streak</span></span>{/if}
      </p>
      <GithubCalendar
        days={usage.heatmap.map((d) => ({ date: d.date, count: d.value }))}
        size="sm"
        tone="primary"
        showTotal={false}
        labels={{ grid: "Tokens per day, last 90 days", contribution: "token", contributions: "tokens" }}
      />
    </section>
  {/if}
</div>
