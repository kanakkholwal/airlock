<script lang="ts">
  import AgentComposer from "#lib/app/AgentComposer.svelte";
  import { goto, invalidate } from "$app/navigation";
  import { initials, scheduleLabel, titleOf } from "#lib/app/format.js";
  import type { ChatTurn } from "#lib/app/types.js";
  import type { ComposerStatus } from "@airlock/ui/components/agents/composer/index.js";
  import { Conversation, ConversationContent, ConversationEmpty, ConversationFooter, ConversationScrollButton } from "@airlock/ui/components/agents/conversation/index.js";
  import { Message, MessageBubble, MessageContent } from "@airlock/ui/components/agents/message/index.js";
  import { Reasoning, ReasoningIcon, ReasoningTitle, ReasoningTrigger } from "@airlock/ui/components/agents/reasoning/index.js";
  import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@airlock/ui/components/ui/alert-dialog/index.js";
  import { Avatar, AvatarFallback } from "@airlock/ui/components/ui/avatar/index.js";
  import { Badge } from "@airlock/ui/components/ui/badge/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@airlock/ui/components/ui/dropdown-menu/index.js";
  import { EmptyDescription, EmptyHeader, EmptyTitle } from "@airlock/ui/components/ui/empty/index.js";
  import { shell } from "#lib/app/shell.svelte.js";
  import { MessageActions, MessageActionsBar, MessageActionsCopy } from "@airlock/ui/components/agents/message-actions/index.js";
  import IconMenu2 from "@tabler/icons-svelte-runes/icons/menu-2";
  import IconHeartHandshake from "@tabler/icons-svelte-runes/icons/heart-handshake";
  import IconHistory from "@tabler/icons-svelte-runes/icons/history";
  import IconDots from "@tabler/icons-svelte-runes/icons/dots";

  /* Decision (product): the conversation opens at the newest message, shows what the agent can
     use in one quiet line, and keeps the failed message in place with a retry, so nothing typed is lost. */

  let { data } = $props();

  let turns = $state<ChatTurn[]>([]);
  let status = $state<ComposerStatus>("idle");
  let error = $state("");
  let lastAsked = "";
  let confirmRemove = $state(false);
  let removing = $state(false);

  // A new agent, or fresh data from the server, replaces the local copy.
  $effect.pre(() => {
    turns = data.messages.slice();
  });

  const title = $derived(titleOf(data.agent.name));
  const subline = $derived([...data.agent.capabilities, scheduleLabel(data.agent.schedule)].filter(Boolean).join(" · ") || "No tools");
  const gated = $derived(Object.values(data.agent.approval).filter((v) => v === "ask").length);
  const approvalNote = $derived(gated ? `${title} asks before ${gated === 1 ? "one action" : `${gated} actions`}.` : "Agents can make mistakes. Check important work.");
  const SUGGESTIONS = ["What can you do for me?", "What do you need from me?"];

  async function send(text: string) {
    error = "";
    lastAsked = text;
    status = "sending";
    const optimistic: ChatTurn = { id: `local-${crypto.randomUUID()}`, role: "user", content: text, createdAt: new Date().toISOString() };
    turns.push(optimistic);
    status = "thinking";
    try {
      const res = await fetch(`/api/agents/${encodeURIComponent(data.agent.name)}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: text }),
      });
      const body = (await res.json().catch(() => null)) as { asked?: ChatTurn; answer?: ChatTurn; error?: string } | null;
      if (!res.ok || !body?.answer) {
        error = body?.error ?? "The agent could not answer. Try again.";
        status = "error";
        return;
      }
      const index = turns.findIndex((t) => t.id === optimistic.id);
      if (index >= 0 && body.asked) turns[index] = body.asked;
      turns.push(body.answer);
      status = "idle";
      await invalidate("app:agents");
    } catch {
      error = "Could not reach Airlock Cloud. Check your connection and try again.";
      status = "error";
    }
  }

  function retry() {
    // The failed question is already on screen, so drop it and ask again.
    const last = turns.at(-1);
    if (last?.role === "user" && last.content === lastAsked) turns.pop();
    void send(lastAsked);
  }

  async function remove() {
    removing = true;
    const res = await fetch(`/api/agents/${encodeURIComponent(data.agent.name)}`, { method: "DELETE" }).catch(() => null);
    removing = false;
    if (res?.ok) {
      confirmRemove = false;
      await goto("/app/chats", { invalidateAll: true });
    } else {
      confirmRemove = false;
      error = "Could not remove that agent. Try again.";
    }
  }
</script>

<svelte:head><title>{title} · Airlock</title></svelte:head>

<header class="flex items-center gap-2 px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
  <Button type="button" variant="ghost" size="icon" class="md:hidden" aria-label="Open agents" onclick={() => (shell.menu = true)}><IconMenu2 size={20} /></Button>
  <Avatar class="size-8 shrink-0"><AvatarFallback class="font-heading font-medium">{initials(data.agent.name)}</AvatarFallback></Avatar>
  <div class="min-w-0 flex-1">
    <h2 class="truncate font-heading font-semibold text-sm leading-tight">{title}</h2>
    <p class="truncate text-[0.6875rem] text-muted-foreground">{subline}</p>
  </div>
  <DropdownMenu>
    <DropdownMenuTrigger>
      {#snippet child({ props })}
        <Button {...props} variant="ghost" size="icon" aria-label="Agent actions"><IconDots size={20} /></Button>
      {/snippet}
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem onclick={() => goto(`/app/chats/${encodeURIComponent(data.agent.name)}/runs`)}>Runs and activity</DropdownMenuItem>
      <DropdownMenuItem onclick={() => (confirmRemove = true)}>Remove agent</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</header>

<Conversation class="min-h-0 flex-1">
  <ConversationContent>
    {#if turns.length === 0}
      <ConversationEmpty>
        <div class="flex flex-col items-center gap-5 pb-[8dvh] text-center">
          <Avatar class="size-16"><AvatarFallback class="font-heading font-medium text-lg">{initials(data.agent.name)}</AvatarFallback></Avatar>
          <EmptyHeader>
            <EmptyTitle>Say hello to {title}</EmptyTitle>
            <EmptyDescription class="line-clamp-3 max-w-prose">{data.agent.description ?? data.agent.instructions}</EmptyDescription>
          </EmptyHeader>
          <ul class="flex flex-wrap justify-center gap-1.5 text-xs" aria-label="What {title} can do">
            {#each data.agent.capabilities as cap (cap)}
              <li><Badge>{cap}{data.agent.approval[cap] === "ask" ? " · asks first" : ""}</Badge></li>
            {:else}
              <li class="text-muted-foreground">No tools yet. It can only chat.</li>
            {/each}
          </ul>
          <div class="flex flex-wrap justify-center gap-2">
            {#each SUGGESTIONS as text (text)}
              <Button type="button" variant="outline" size="sm" roundness="full" onclick={() => send(text)}>{text}</Button>
            {/each}
          </div>
        </div>
      </ConversationEmpty>
    {/if}

    {#each turns as turn (turn.id)}
      <Message align={turn.role === "user" ? "end" : "start"} aria-label={turn.role === "user" ? "You" : title}>
        <MessageContent>
          <MessageBubble variant={turn.role === "user" ? "default" : "card"} class="whitespace-pre-wrap">{turn.content}</MessageBubble>
          {#if turn.role === "assistant" && turn.runId}
            {@const activity = `/app/chats/${encodeURIComponent(data.agent.name)}/runs/${encodeURIComponent(turn.runId)}`}
            {#if turn.approvals?.some((a) => a.state === "pending")}
              <Button size="sm" class="self-start" href={activity}><IconHeartHandshake size={16} />Review and approve</Button>
            {/if}
            <MessageActions>
              <MessageActionsBar>
                <MessageActionsCopy text={turn.content} />
                <Button variant="ghost" size="icon-xs" href={activity} aria-label="See what it did" title="See what it did"><IconHistory /></Button>
              </MessageActionsBar>
            </MessageActions>
          {/if}
        </MessageContent>
      </Message>
    {/each}

    {#if status === "thinking"}
      <Reasoning thinking>
        <ReasoningTrigger>
          <ReasoningIcon />
          <ReasoningTitle>{title} is thinking</ReasoningTitle>
        </ReasoningTrigger>
      </Reasoning>
    {/if}
    {#if error}<p class="px-2 text-destructive text-sm" role="alert">{error}</p>{/if}
  </ConversationContent>
  <ConversationScrollButton />
  <ConversationFooter class="pb-[max(0.75rem,env(safe-area-inset-bottom))]">
    <AgentComposer
      placeholder="Message {title}"
      {status}
      sections={[{ label: "Ask", items: SUGGESTIONS.map((text) => ({ title: text, text })) }]}
      note={approvalNote}
      onSubmit={send}
      onRetry={retry}
      onStop={() => (status = "idle")}
    />
  </ConversationFooter>
</Conversation>

<AlertDialog bind:open={confirmRemove}>
  <AlertDialogContent>
    <AlertDialogHeader>
      <AlertDialogTitle>Remove {title}?</AlertDialogTitle>
      <AlertDialogDescription>Its conversation is deleted with it. This can’t be undone.</AlertDialogDescription>
    </AlertDialogHeader>
    <AlertDialogFooter>
      <AlertDialogCancel>Keep it</AlertDialogCancel>
      <AlertDialogAction destructive disabled={removing} onclick={remove}>Remove</AlertDialogAction>
    </AlertDialogFooter>
  </AlertDialogContent>
</AlertDialog>
