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
  import { Composer, ComposerContent, ComposerFooter, ComposerFooterEnd, ComposerSubmit, type ComposerStatus } from "@airlock/ui/components/agents/composer/index.js";
  import { Conversation, ConversationContent, ConversationEmpty, ConversationFooter, ConversationScrollButton } from "@airlock/ui/components/agents/conversation/index.js";
  import { Message, MessageBubble, MessageContent } from "@airlock/ui/components/agents/message/index.js";
  import { Reasoning, ReasoningIcon, ReasoningTitle, ReasoningTrigger } from "@airlock/ui/components/agents/reasoning/index.js";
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

<div class="flex h-[calc(100dvh-6rem)] flex-col">
  <div class="flex items-center justify-between pb-2">
    <h1 class="font-heading font-semibold text-lg">Build an agent</h1>
    <Button href="/app" variant="ghost" size="sm">Your agents</Button>
  </div>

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
      <Composer variant="plain" {status} onSubmit={send} onRetry={ask} onStop={() => (status = "idle")}>
        <ComposerContent placeholder="Describe what the agent should do" minRows={1} />
        <ComposerFooter>
          <ComposerFooterEnd><ComposerSubmit /></ComposerFooterEnd>
        </ComposerFooter>
      </Composer>
    </ConversationFooter>
  </Conversation>
</div>
