<script lang="ts">
  import IconMessage from "@tabler/icons-svelte-runes/icons/message";
  import IconMicrophone2 from "@tabler/icons-svelte-runes/icons/microphone-2";
  import IconGauge from "@tabler/icons-svelte-runes/icons/gauge";
  import { commands, type SystemMemory } from "../../../bindings";
  import { llm } from "#lib/llm.svelte.js";
  import { speech } from "#lib/speech.svelte.js";
  import { rateRealtime, rateSpeed, speedLabel, type SpeedRating } from "#lib/speed.js";
  import {
    LoadedModels,
    LoadedModelsContent,
    LoadedModelsEmpty,
    LoadedModelsHeader,
    LoadedModelsList,
    LoadedModelsMemory,
    LoadedModelsTrigger,
    type LoadedModel,
  } from "@airlock/ui/components/ui/loaded-models/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";

  // Decision (product): the in-memory popover is the Baby UI Loaded Models component, fed from
  // Airlock's chat and dictation models, with one quiet row each: what it is, whether it is in
  // memory, how fast it ran, and the one action. The speed test needs the chat engine, so it sits here.
  const tone: Record<SpeedRating, "success" | "info" | "warning" | "destructive"> = {
    excellent: "success",
    decent: "info",
    usable: "warning",
    slow: "destructive",
  };
  const MB = 1_048_576;

  let open = $state(false);
  let memory = $state<SystemMemory | null>(null);

  $effect(() => {
    if (open) void commands.llmSystemMemory().then((m) => (memory = m));
  });

  const chatState = $derived(llm.engine.state);
  const chatLoaded = $derived((chatState === "ready" || chatState === "loading") && llm.current !== null);
  const chatSpeed = $derived(llm.speed && llm.speed.model === llm.current?.id ? llm.speed.value : null);

  const speechInfo = $derived(speech.models.find((m) => m.id === (speech.loadedModel ?? speech.current)));
  const dictationSpeed = $derived(
    speech.lastRun && speech.lastRun.waitSeconds > 0 ? speech.lastRun.audioSeconds / speech.lastRun.waitSeconds : null,
  );

  const models = $derived.by<LoadedModel[]>(() => {
    const list: LoadedModel[] = [];

    if (chatLoaded && llm.current) {
      const rating = chatSpeed === null ? null : rateSpeed(chatSpeed);
      list.push({
        id: "chat",
        name: llm.current.name,
        kind: "Chat",
        state: chatState === "loading" ? "loading" : "ready",
        size: llm.current.size_bytes,
        measurement:
          chatSpeed !== null && rating
            ? { value: Math.min(100, (chatSpeed / 150) * 100), tone: tone[rating], label: `${chatSpeed.toFixed(0)} tok/s`, badge: speedLabel[rating] }
            : undefined,
      });
    } else if (chatState !== "failed" && llm.engines.some((e) => e.installed) && llm.downloaded.length > 0) {
      list.push({ id: "chat", name: "Chat model", kind: "Chat", state: "idle", status: "Loads on send" });
    }

    if (speech.loadedModel || speech.loadingModel) {
      const rating = dictationSpeed === null ? null : rateRealtime(dictationSpeed);
      list.push({
        id: "speech",
        name: speechInfo?.name ?? "Speech model",
        kind: "Dictation",
        state: speech.loadingModel ? "loading" : "ready",
        size: speechInfo ? speechInfo.size_mb * MB : undefined,
        measurement:
          dictationSpeed !== null && rating
            ? { value: Math.min(100, (dictationSpeed / 40) * 100), tone: tone[rating], label: `${dictationSpeed.toFixed(0)}× realtime`, badge: speedLabel[rating] }
            : undefined,
      });
    } else if (speech.current && speechInfo) {
      list.push({ id: "speech", name: speechInfo.name, kind: "Dictation", state: "idle", status: "Loads on use" });
    }

    return list;
  });

  // Each kind frees itself its own way.
  function unload(id: string) {
    if (id === "chat") void llm.stop();
    else if (id === "speech") void speech.unload();
  }

  function load(id: string) {
    if (id === "chat") void llm.ensureLoaded();
    else if (id === "speech" && speech.current) void speech.use(speech.current);
  }
</script>

<LoadedModels {models} bind:open onLoad={load} onUnload={unload}>
  <LoadedModelsTrigger />
  <LoadedModelsContent class="flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-1 p-1.5">
    <LoadedModelsHeader class="px-2.5 pt-1.5 pb-1" />
    <LoadedModelsList>
      {#snippet item(m)}
        {@const speed = m.measurement?.label}
        <div class="flex items-center gap-3 rounded-xl px-2.5 py-2">
          <span class="relative grid size-8 shrink-0 place-items-center rounded-lg bg-foreground/[0.05] text-muted-foreground">
            {#if m.id === "speech"}<IconMicrophone2 size={16} />{:else}<IconMessage size={16} />{/if}
            <span class="absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-popover {m.state === 'ready' ? 'bg-success' : m.state === 'loading' ? 'animate-pulse bg-warning' : 'bg-muted-foreground/40'}"></span>
          </span>
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="truncate text-sm font-medium">{m.name}</span>
            <span class="truncate text-xs text-muted-foreground tabular-nums">
              {[m.kind, m.status ?? (m.state === "ready" ? "In memory" : m.state === "loading" ? "Loading" : "Not loaded"), speed].filter(Boolean).join(" · ")}
            </span>
          </span>
          {#if m.state === "ready"}
            <Button size="sm" variant="ghost" onclick={() => unload(m.id)}>Unload</Button>
          {:else if m.state === "idle"}
            <Button size="sm" variant="secondary" onclick={() => load(m.id)}>Load</Button>
          {/if}
        </div>
      {/snippet}
    </LoadedModelsList>
    <LoadedModelsEmpty />
    {#if memory}
      <div class="border-t border-border pt-2"><LoadedModelsMemory total={memory.total_bytes} class="px-2.5" /></div>
    {/if}
    {#if chatState === "ready"}
      <button
        type="button"
        class="mx-1 mb-1 flex h-8 items-center gap-1.5 rounded-lg px-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground disabled:opacity-60"
        disabled={llm.testingSpeed}
        onclick={() => llm.testSpeed()}
      >
        <IconGauge size={14} />{llm.testingSpeed ? "Testing chat speed" : chatSpeed === null ? "Test chat speed" : "Test chat speed again"}
      </button>
    {/if}
  </LoadedModelsContent>
</LoadedModels>
