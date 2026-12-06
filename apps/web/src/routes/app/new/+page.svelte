<script lang="ts">
  import {
    ApprovalGate,
    ApprovalGateActions,
    ApprovalGateArgs,
    ApprovalGateBody,
    ApprovalGateEditor,
    ApprovalGateHeader,
    ApprovalGateReceipt,
    ApprovalGateSummary,
    ApprovalGateTitle,
    type ApprovalRequest,
    type ApprovalStatus,
    type JsonValue,
  } from "@airlock/ui/components/agents/approval-gate/index.js";
  import type { ComposerStatus } from "@airlock/ui/components/agents/composer/index.js";
  import { Conversation, ConversationContent, ConversationEmpty, ConversationFooter, ConversationScrollButton } from "@airlock/ui/components/agents/conversation/index.js";
  import { Message, MessageBubble, MessageContent } from "@airlock/ui/components/agents/message/index.js";
  import { Reasoning, ReasoningIcon, ReasoningTitle, ReasoningTrigger } from "@airlock/ui/components/agents/reasoning/index.js";
  import { page } from "$app/state";
  import AgentComposer from "#lib/app/AgentComposer.svelte";
  import { onMount } from "svelte";
  import { titleOf } from "#lib/app/format.js";
  import MobileBar from "#lib/app/MobileBar.svelte";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { EmptyDescription, EmptyHeader, EmptyTitle } from "@airlock/ui/components/ui/empty/index.js";

  /* Decision (product): the user describes a job, the builder proposes an agent as a sign-off card,
     and nothing exists until they approve. The server drops invalid specs and forces outbound
     tools to ask, so the card never shows something the runtime would refuse. */

  interface Spec {
    name: string;
    instructions: string;
    capabilities: string[];
    approval: Record<string, string>;
    schedule?: string;
  }
  interface Turn {
    id: number;
    role: "user" | "assistant";
    content: string;
    spec?: Spec;
    status?: ApprovalStatus;
    busy?: boolean;
    note?: string;
  }

  const SUGGESTIONS = [
    "Brief me every morning on the sites I follow",
    "Summarize anything I paste into it",
    "Watch a page and tell me when it changes",
  ];

  let turns = $state<Turn[]>([]);
  let status = $state<ComposerStatus>("idle");
  let error = $state("");
  let nextId = 1;
  const now = Date.now();

  const request = (spec: Spec): ApprovalRequest => ({
    tool: "agents.create",
    title: `Create "${spec.name}"`,
    summary: spec.instructions,
    risk: spec.capabilities.includes("browser") ? "medium" : "low",
    args: spec as unknown as Record<string, JsonValue>,
  });

  // The dashboard hands its first sentence over in ?q=, so the builder starts working at once.
  onMount(() => {
    const q = page.url.searchParams.get("q")?.trim();
    if (q) {
      history.replaceState(history.state, "", page.url.pathname);
      void send(q);
    }
  });

  async function send(text: string) {
    error = "";
    turns.push({ id: nextId++, role: "user", content: text });
    await ask();
  }

  async function ask() {
    status = "thinking";
    try {
      const res = await fetch("/api/builder", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: turns.map(({ role, content }) => ({ role, content })) }),
      });
      const data = (await res.json().catch(() => null)) as { reply?: string; spec?: Spec; error?: string } | null;
      if (!res.ok || !data?.reply) {
        error = data?.error ?? "The builder could not answer. Try again.";
        status = "error";
        return;
      }
      turns.push({ id: nextId++, role: "assistant", content: data.reply, spec: data.spec, status: data.spec ? "pending" : undefined });
      status = "idle";
    } catch {
      error = "Could not reach Airlock Cloud. Check your connection and try again.";
      status = "error";
    }
  }

  async function create(turn: Turn) {
    if (!turn.spec) return;
    turn.busy = true;
    const res = await fetch("/api/agents", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(turn.spec),
    }).catch(() => null);
    turn.busy = false;
    if (res?.ok) {
      turn.status = "approved";
      turn.note = "Created. It is in your agents.";
      return;
    }
    const data = (await res?.json().catch(() => null)) as { error?: string } | null;
    error = data?.error ?? "Could not create that agent.";
  }
</script>

<svelte:head><title>Build an agent · Airlock</title></svelte:head>

<MobileBar><h1 class="font-bold font-heading">Build an agent</h1></MobileBar>

<div class="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col pt-2">
  <Conversation class="min-h-0 flex-1">
    <ConversationContent>
      {#if turns.length === 0}
        <ConversationEmpty>
          <EmptyHeader>
            <EmptyTitle>What should your agent do?</EmptyTitle>
            <EmptyDescription>Describe the job. I will propose an agent, and nothing is created until you approve.</EmptyDescription>
          </EmptyHeader>
          <div class="flex flex-wrap justify-center gap-2 pt-4">
            {#each SUGGESTIONS as text (text)}
              <Button type="button" variant="outline" size="sm" roundness="full" onclick={() => send(text)}>{text}</Button>
            {/each}
          </div>
        </ConversationEmpty>
      {/if}

      {#each turns as turn (turn.id)}
        <Message align={turn.role === "user" ? "end" : "start"} animated={false}>
          <MessageContent>
            <MessageBubble variant={turn.role === "user" ? "default" : "ghost"}>{turn.content}</MessageBubble>
            {#if turn.spec && turn.status}
              <ApprovalGate
                request={request(turn.spec)}
                status={turn.status}
                {now}
                busy={turn.busy}
                note={turn.note}
                onEditingChange={(editing) => (turn.status = editing ? "editing" : "pending")}
              >
                <ApprovalGateReceipt />
                <ApprovalGateBody>
                  <ApprovalGateHeader />
                  <ApprovalGateTitle />
                  <ApprovalGateSummary />
                  <ApprovalGateArgs />
                  <ApprovalGateEditor
                    onEdit={(args) => {
                      turn.spec = args as unknown as Spec;
                      turn.status = "pending";
                    }}
                  />
                  <ApprovalGateActions onApprove={() => create(turn)} onDeny={() => (turn.status = "denied")} />
                </ApprovalGateBody>
              </ApprovalGate>
              {#if turn.status === "approved"}
                <Button href="/app/chats/{encodeURIComponent(turn.spec.name)}" class="mt-2 self-start">Chat with {titleOf(turn.spec.name)}</Button>
              {/if}
            {/if}
          </MessageContent>
        </Message>
      {/each}

      {#if status === "thinking"}
        <Reasoning thinking>
          <ReasoningTrigger>
            <ReasoningIcon />
            <ReasoningTitle>Designing your agent</ReasoningTitle>
          </ReasoningTrigger>
        </Reasoning>
      {/if}
      {#if error}<p class="text-destructive text-sm" role="alert">{error}</p>{/if}
    </ConversationContent>
    <ConversationScrollButton />
    <ConversationFooter>
      <AgentComposer placeholder="Describe what the agent should do" {status} note="You approve every agent before it exists." onSubmit={send} onRetry={ask} onStop={() => (status = "idle")} />
    </ConversationFooter>
  </Conversation>
</div>
