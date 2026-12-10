<script lang="ts">
  import { goto } from "$app/navigation";
  import { titleOf, when } from "#lib/app/format.js";
  import { type AgentActivity, cost, flatten, RunInspector, statusWord, tokens } from "@airlock/ui/components/agents/run-inspector/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { ArrowLeftIcon } from "@solar-icons/svelte/linear";

  let { data } = $props();

  let run = $state<AgentActivity | null>(null);
  let error = $state<string>();
  $effect.pre(() => {
    run = data.run;
  });

  const title = $derived(titleOf(data.agent.name));
  const runs = $derived(`/app/chats/${encodeURIComponent(data.agent.name)}/runs`);
  const live = $derived(run ? flatten(run).some((r) => r.agent.status === "running") : false);
  const helpers = $derived(run ? flatten(run).length - 1 : 0);
  const summary = $derived(
    run
      ? [statusWord(run.status), run.startedAt ? when(run.startedAt) : "", tokens(run.stats.tokens), cost(run.usage?.costUsd), helpers ? `${helpers} helpers` : ""]
          .filter(Boolean)
          .join(" · ")
      : "",
  );

  async function refresh() {
    const path = `/api/agents/${encodeURIComponent(data.agent.name)}/runs/${encodeURIComponent(data.run.runId)}/activity`;
    const res = await fetch(path).catch(() => null);
    if (!res?.ok) {
      error = "The connection dropped. Your run is safe; try again in a moment.";
      return;
    }
    error = undefined;
    run = (await res.json()) as AgentActivity;
  }

  /**
   * Answers an approval. An approved call continues as a new run, so the page moves there; a
   * declined one stays and refreshes. Throwing keeps the gate open for another try.
   */
  async function decide(approvalId: string, approve: boolean) {
    const res = await fetch(`/api/agents/${encodeURIComponent(data.agent.name)}/approvals/${encodeURIComponent(approvalId)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ approve }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { runId?: string; error?: string } | null;
    if (!res?.ok) {
      error = body?.error ?? "Your answer did not reach the agent. Try again.";
      throw new Error(error);
    }
    if (body?.runId && body.runId !== data.run.runId) {
      await goto(`${runs}/${encodeURIComponent(body.runId)}`);
      return;
    }
    await refresh();
  }

  // Decision (product): a live run refreshes every 2 seconds until nothing is working; a socket can replace this later.
  $effect(() => {
    if (!live) return;
    const timer = setInterval(refresh, 2000);
    return () => clearInterval(timer);
  });
</script>

<svelte:head><title>Run · {title}</title></svelte:head>

<header class="flex items-center gap-2 px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
  <Button variant="ghost" size="icon" aria-label="Back to runs" onclick={() => goto(runs)}><ArrowLeftIcon size={20} /></Button>
  <div class="min-w-0 flex-1">
    <h2 class="truncate font-heading font-semibold text-sm leading-tight">{title}</h2>
    <p class="truncate text-[0.6875rem] text-muted-foreground" aria-live="polite">{summary}</p>
  </div>
</header>

<main class="mx-auto w-full max-w-3xl flex-1 overflow-y-auto px-4 pb-8">
  <RunInspector {run} {error} onRetry={refresh} onDecide={decide} />
</main>
