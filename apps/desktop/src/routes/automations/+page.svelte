<script lang="ts">
  import { onMount } from "svelte";
  import IconCirclePlus from "@tabler/icons-svelte-runes/icons/circle-plus";
  import IconBolt from "@tabler/icons-svelte-runes/icons/bolt";
  import IconCalendar from "@tabler/icons-svelte-runes/icons/calendar";
  import IconCpu from "@tabler/icons-svelte-runes/icons/cpu";
  import IconClock from "@tabler/icons-svelte-runes/icons/clock";
  import IconAlertTriangle from "@tabler/icons-svelte-runes/icons/alert-triangle";
  import IconMoon from "@tabler/icons-svelte-runes/icons/moon";
  import IconPencil from "@tabler/icons-svelte-runes/icons/pencil";
  import IconPlayerPlay from "@tabler/icons-svelte-runes/icons/player-play";
  import IconRefresh from "@tabler/icons-svelte-runes/icons/refresh";
  import IconTrash from "@tabler/icons-svelte-runes/icons/trash";
  import type { Automation, ModelChoice, Recipe } from "../../bindings";
  import { connections } from "#lib/connections.svelte.js";
  import { llm } from "#lib/llm.svelte.js";
  import { remoteName } from "#lib/model-browser.js";
  import { brandFor, type Brand } from "#lib/brands.js";
  import BrandLogo from "#lib/components/app/brand/brand-logo.svelte";
  import { ACTIONS, actionLabel, automations } from "#lib/automations.svelte.js";
  import { inTauri } from "#lib/env.js";
  import { formatDate } from "#lib/format.js";
  import { describeCron, fromCron, toCron, type Freq } from "#lib/schedule.js";
  import ConfirmDialog from "#lib/components/app/confirm-dialog.svelte";
  import SplitAction from "#lib/components/app/split-action.svelte";
  import StateView from "#lib/components/app/state-view.svelte";
  import { Alert, AlertDescription } from "@airlock/ui/components/ui/alert/index.js";
  import { Badge } from "@airlock/ui/components/ui/badge/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { Combobox, ComboboxContent, ComboboxTrigger } from "@airlock/ui/components/ui/combobox/index.js";
  import { ComboboxEmpty, ComboboxGroup, ComboboxInput, ComboboxItem, ComboboxList } from "@airlock/ui/components/ui/command/index.js";
  import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@airlock/ui/components/ui/dialog/index.js";
  import { Textarea } from "@airlock/ui/components/ui/textarea/index.js";
  import { Input } from "@airlock/ui/components/ui/input/index.js";
  import { Label } from "@airlock/ui/components/ui/label/index.js";
  import { ScrollArea } from "@airlock/ui/components/ui/scroll-area/index.js";
  import { Select, SelectContent, SelectItem, SelectTrigger } from "@airlock/ui/components/ui/select/index.js";
  import { Skeleton } from "@airlock/ui/components/ui/skeleton/index.js";
  import { Switch } from "@airlock/ui/components/ui/switch/index.js";

  // Decision (product): automations run on this computer, in the user's time zone, while Airlock
  // is open; a missed run is skipped or run once. Library summaries stay on the local model
  // (private by default); a prompt automation may use a linked model.
  const FREQS: { value: Freq; label: string }[] = [
    { value: "daily", label: "Every day" },
    { value: "weekdays", label: "Weekdays" },
    { value: "hourly", label: "Every hour" },
    { value: "custom", label: "Custom (cron)" },
  ];
  const CATCHUP = [
    { value: "run_once", label: "Run once when Airlock opens" },
    { value: "skip", label: "Skip it" },
  ];
  const TEMPLATES = [
    { name: "Nightly digest", about: "Summarize the notes and recordings you made today, ready for the morning.", freq: "daily" as Freq, time: "00:00", icon: IconMoon },
    { name: "Workday wrap-up", about: "A summary of what you dictated and saved, at the end of each workday.", freq: "weekdays" as Freq, time: "18:00", icon: IconCalendar },
    { name: "Hourly catch-up", about: "Keep summaries fresh while you work, one small pass every hour.", freq: "hourly" as Freq, time: "00:00", icon: IconRefresh },
  ];

  const zones = $derived([
    { value: "system", label: `This computer (${automations.zone?.system ?? "…"})` },
    ...(typeof Intl !== "undefined" && "supportedValuesOf" in Intl ? (Intl as any).supportedValuesOf("timeZone") : []).map((z: string) => ({ value: z, label: z })),
  ]);

  let editOpen = $state(false);
  let editing = $state<number | null>(null);
  let name = $state("");
  let action = $state(ACTIONS[0].value);
  let freq = $state<Freq>("daily");
  let time = $state("00:00");
  let custom = $state("");
  let catchup = $state("run_once");
  let prompt = $state("");
  let model = $state("local");
  let formError = $state<string | null>(null);
  let saving = $state(false);
  let deleting = $state<Automation | null>(null);
  let deleteOpen = $state(false);
  let zoneError = $state<string | null>(null);
  let zoneOpen = $state(false);

  onMount(() => void automations.init());

  // "local" or "<connection id>::<model id>", so one Select can hold both kinds.
  const modelOptions = $derived([
    { value: "local", label: `This computer${llm.current ? `, ${llm.current.name}` : ""}`, brand: undefined as Brand | undefined },
    ...connections.list.flatMap((c) =>
      (connections.models[c.id] ?? [])
        .filter((m) => connections.canChat(m))
        .map((m) => ({ value: `${c.id}::${m.id}`, label: remoteName(m), brand: brandFor(c.provider) })),
    ),
  ]);
  const pickedModel = $derived(modelOptions.find((o) => o.value === model));
  const toChoice = (v: string): ModelChoice => {
    const [connection_id, id] = v.split("::");
    return id ? { source: "linked", connection_id, model: id } : { source: "local" };
  };
  const fromChoice = (c: ModelChoice | undefined) => (c && c.source === "linked" ? `${c.connection_id}::${c.model}` : "local");
  const askOf = (r: Recipe | null | undefined) => r?.steps.find((s) => s.kind === "ask");

  // Cloud models are listed only when someone opens the picker, never on page load.
  async function loadModels() {
    if (!connections.loaded) await connections.load();
    for (const c of connections.list) if (!connections.models[c.id]) void connections.loadModels(c.id);
  }
  const modelLabel = (a: Automation) => {
    const ask = askOf(a.recipe);
    if (!ask || ask.kind !== "ask") return actionLabel(a.action);
    const v = fromChoice(ask.models[0]);
    return `Prompt with ${v === "local" ? "this computer" : (modelOptions.find((o) => o.value === v)?.label ?? v.split("::")[1])}`;
  };

  function openNew(t?: (typeof TEMPLATES)[number]) {
    editing = null;
    name = t?.name ?? "";
    action = ACTIONS[0].value;
    freq = t?.freq ?? "daily";
    time = t?.time ?? "00:00";
    custom = "";
    catchup = "run_once";
    prompt = "";
    model = "local";
    formError = null;
    editOpen = true;
  }

  function openEdit(a: Automation) {
    const p = fromCron(a.cron);
    editing = a.id;
    name = a.name;
    action = a.action;
    freq = p.freq;
    time = p.time;
    custom = p.cron;
    catchup = a.catchup;
    const ask = askOf(a.recipe);
    prompt = ask && ask.kind === "ask" ? ask.instruction : "";
    model = ask && ask.kind === "ask" ? fromChoice(ask.models[0]) : "local";
    if (a.action === "recipe") void loadModels();
    formError = null;
    editOpen = true;
  }

  async function submit() {
    saving = true;
    const existing = automations.items.find((a) => a.id === editing);
    formError = await automations.save({
      id: editing,
      name,
      cron: toCron(freq, time, custom),
      action,
      enabled: existing?.enabled ?? true,
      catchup,
      recipe:
        action === "recipe"
          ? { steps: [{ kind: "ask", instruction: prompt.trim(), models: [toChoice(model)] }, { kind: "save_note", title: name.trim() }] }
          : null,
    });
    saving = false;
    if (!formError) editOpen = false;
  }

  async function changeZone(value: string) {
    zoneError = await automations.setZone(value);
  }

  const statusText = (a: Automation) => {
    const r = automations.lastRun(a.id);
    if (automations.running.includes(a.id) || r?.status === "running") return "Running now";
    if (!r) return "Has not run yet";
    return `${r.status === "failed" ? "Failed" : r.status === "skipped" ? "Skipped" : "Last run"} ${formatDate(r.started_ms)}${r.message ? `: ${r.message}` : ""}`;
  };
  const scheduleOf = (t: (typeof TEMPLATES)[number]) => describeCron(toCron(t.freq, t.time, ""));
</script>

<div class="flex h-full flex-col bg-(--sidebar)">
  <header class="flex h-12 shrink-0 items-center justify-between gap-3 px-5">
    <h1 class="text-base font-semibold">Automations</h1>
    {#if inTauri() && automations.loaded}
      <Button size="sm" class="gap-1.5" onclick={() => openNew()}><IconCirclePlus size={16} />New automation</Button>
    {/if}
  </header>

  <section class="mx-3 mb-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-background dark:bg-card" aria-label="Automations">
    <ScrollArea maxHeight="100%" scrollbar="hover" class="min-h-0 flex-1">
      <div class="mx-auto flex w-full max-w-5xl flex-col gap-8 px-6 pt-6 pb-10">
        {#if !inTauri()}
          <StateView icon={IconBolt} title="Open the Airlock app to set up automations" />
        {:else if !automations.loaded}
          <div class="grid gap-3 md:grid-cols-3" role="status" aria-label="Loading automations">
            {#each [0, 1, 2] as i (i)}<Skeleton class="h-40 rounded-2xl" />{/each}
          </div>
        {:else}
          <section class="flex flex-col gap-3">
            <header>
              <h2 class="text-sm font-semibold">Start with a template</h2>
              <p class="text-sm text-muted-foreground">Pick one, adjust the time, and it runs on this computer with your local model.</p>
            </header>
            <div class="grid gap-3 md:grid-cols-3">
              {#each TEMPLATES as t (t.name)}
                <button
                  type="button"
                  onclick={() => openNew(t)}
                  class="group flex flex-col gap-3 rounded-2xl bg-muted p-4 text-start outline-none transition-colors duration-150 hover:bg-foreground/[0.07] focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span class="flex size-8 items-center justify-center rounded-lg bg-background text-muted-foreground dark:bg-card"><t.icon size={18} /></span>
                  <span class="flex flex-col gap-1">
                    <span class="text-sm font-semibold">{t.name}</span>
                    <span class="text-sm text-muted-foreground text-pretty">{t.about}</span>
                  </span>
                  <span class="mt-auto flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums"><IconClock size={14} />{scheduleOf(t)}</span>
                </button>
              {/each}
            </div>
          </section>

          {#if zoneError || automations.error}
            <Alert variant="destructive"><IconAlertTriangle size={18} /><AlertDescription>{zoneError ?? automations.error}</AlertDescription></Alert>
          {/if}

          <section class="flex flex-col gap-3 border-t border-border pt-8">
            {#if automations.items.length === 0}
              <StateView icon={IconClock} title="No automations yet" description="Runs only while Airlock is open. Missed runs can catch up when it opens.">
                {#snippet actions()}
                  <Button variant="secondary" class="gap-1.5" onclick={() => openNew()}><IconCirclePlus size={16} />New automation</Button>
                {/snippet}
              </StateView>
            {:else}
              <header class="flex items-baseline justify-between gap-3">
                <h2 class="text-sm font-semibold">Your automations</h2>
                <span class="text-xs text-muted-foreground tabular-nums">{automations.items.filter((a) => a.enabled).length} of {automations.items.length} on</span>
              </header>
              <ul class="divide-y divide-border overflow-hidden rounded-2xl bg-muted/60 dark:bg-muted/40">
                {#each automations.items as a (a.id)}
                  {@const failed = automations.lastRun(a.id)?.status === "failed"}
                  <li class="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5">
                    <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-background text-muted-foreground dark:bg-card"><IconBolt size={18} /></span>
                    <div class="min-w-0 flex-1">
                      <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span class="truncate text-sm font-semibold">{a.name}</span>
                        {#if !a.enabled}<Badge size="sm" variant="secondary">Paused</Badge>{/if}
                        {#if a.catchup === "skip"}<Badge size="sm" variant="secondary">Skips missed runs</Badge>{/if}
                      </div>
                      <p class="truncate text-xs text-muted-foreground">{modelLabel(a)} · {describeCron(a.cron)}</p>
                      <p class="truncate text-xs tabular-nums {failed ? 'text-destructive-strong' : 'text-muted-foreground'}">
                        {a.enabled && a.next_run_ms ? `Next ${formatDate(a.next_run_ms)}. ` : ""}{statusText(a)}
                      </p>
                    </div>
                    <div class="flex items-center gap-3">
                      <SplitAction
                        variant="secondary"
                        disabled={automations.running.includes(a.id)}
                        onclick={() => automations.runNow(a.id)}
                        menuLabel={`More for ${a.name}`}
                        items={[
                          { label: "Edit", icon: IconPencil, onselect: () => openEdit(a) },
                          { label: "Delete", icon: IconTrash, destructive: true, onselect: () => ((deleting = a), (deleteOpen = true)) },
                        ]}
                      >
                        <IconPlayerPlay size={16} />{automations.running.includes(a.id) ? "Running" : "Run now"}
                      </SplitAction>
                      <Switch aria-label={`Run ${a.name} on schedule`} checked={a.enabled} onCheckedChange={(v) => automations.setEnabled(a, v)} />
                    </div>
                  </li>
                {/each}
              </ul>
            {/if}
          </section>
        {/if}
      </div>
    </ScrollArea>
  </section>
</div>

<Dialog bind:open={editOpen} variant="framed" size="lg">
  <DialogContent class="w-[min(40rem,calc(100vw-2rem))]">
    <DialogTitle>{editing === null ? "Create automation" : "Edit automation"}</DialogTitle>
    <DialogDescription>Runs on this computer on your schedule.</DialogDescription>
    <form
      id="automation-form"
      class="mt-5 flex flex-col gap-5"
      onsubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div class="flex flex-col gap-2">
        <Label for="auto-name">Name</Label>
        <Input id="auto-name" bind:value={name} placeholder={action === "recipe" ? "Morning briefing" : "Nightly digest"} />
      </div>
      <div class="grid gap-4 {action === 'recipe' ? 'sm:grid-cols-2' : ''}">
        <div class="flex flex-col gap-2">
          <Label>What it does</Label>
          <Select
            items={ACTIONS}
            bind:value={
              () => action,
              (v) => {
                action = v;
                if (v === "recipe") void loadModels();
              }
            }
          >
            <SelectTrigger class="w-full"><span class="truncate">{actionLabel(action)}</span></SelectTrigger>
            <SelectContent>
              {#each ACTIONS as o (o.value)}<SelectItem value={o.value}>{o.label}</SelectItem>{/each}
            </SelectContent>
          </Select>
          <p class="text-xs text-muted-foreground">{ACTIONS.find((o) => o.value === action)?.hint}</p>
        </div>
        {#if action === "recipe"}
          <div class="flex flex-col gap-2">
            <Label>Model</Label>
            <Select items={modelOptions} bind:value={model}>
              <SelectTrigger class="w-full">
                <span class="flex min-w-0 items-center gap-2">
                  {#if pickedModel?.brand}<BrandLogo brand={pickedModel.brand} size={14} />{:else}<IconCpu size={14} class="shrink-0 text-muted-foreground" />{/if}
                  <span class="truncate">{pickedModel?.label ?? "This computer"}</span>
                </span>
              </SelectTrigger>
              <SelectContent>
                <!-- The provider shows as its logo, not as text after every name. -->
                {#each modelOptions as o (o.value)}
                  <SelectItem value={o.value} label={o.label}>
                    {#if o.brand}<BrandLogo brand={o.brand} size={14} />{:else}<IconCpu size={14} class="shrink-0 text-muted-foreground" />{/if}
                    {o.label}
                  </SelectItem>
                {/each}
              </SelectContent>
            </Select>
            <p class="text-xs text-muted-foreground">
              {model === "local" ? "Runs on this computer. Nothing leaves it." : "Your prompt goes to the linked account. No library item is sent."}
              {#if connections.list.length === 0}<a href="/settings?tab=connections" class="text-primary hover:underline hover:underline-offset-2">Link an account</a> for cloud models.{/if}
            </p>
          </div>
        {/if}
      </div>
      {#if action === "recipe"}
        <div class="flex flex-col gap-2">
          <Label for="auto-prompt">Prompt</Label>
          <Textarea id="auto-prompt" rows={4} bind:value={prompt} placeholder="Give me three ideas for today, one line each." />
        </div>
      {/if}
      <div class="grid gap-4 {freq === 'daily' || freq === 'weekdays' ? 'grid-cols-2' : 'grid-cols-1'}">
        <div class="flex flex-col gap-2">
          <Label>Schedule</Label>
          <Select items={FREQS} bind:value={freq}>
            <SelectTrigger class="w-full"><span class="truncate">{FREQS.find((o) => o.value === freq)?.label}</span></SelectTrigger>
            <SelectContent>
              {#each FREQS as o (o.value)}<SelectItem value={o.value}>{o.label}</SelectItem>{/each}
            </SelectContent>
          </Select>
        </div>
        {#if freq === "daily" || freq === "weekdays"}
          <div class="flex flex-col gap-2">
            <Label for="auto-time">Time</Label>
            <Input id="auto-time" type="time" bind:value={time} />
          </div>
        {/if}
      </div>
      {#if freq === "custom"}
        <div class="flex flex-col gap-2">
          <Label for="auto-cron">Cron expression</Label>
          <Input id="auto-cron" bind:value={custom} placeholder="*/30 * * * *" class="font-mono" />
        </div>
      {/if}
      <div class="flex flex-col gap-2">
        <Label>If Airlock was closed at that time</Label>
        <Select items={CATCHUP} bind:value={catchup}>
          <SelectTrigger class="w-full"><span class="truncate">{CATCHUP.find((o) => o.value === catchup)?.label}</span></SelectTrigger>
          <SelectContent>
            {#each CATCHUP as o (o.value)}<SelectItem value={o.value}>{o.label}</SelectItem>{/each}
          </SelectContent>
        </Select>
      </div>
      {#if formError}
        <Alert variant="destructive"><IconAlertTriangle size={18} /><AlertDescription>{formError}</AlertDescription></Alert>
      {/if}
    </form>
    <DialogFooter class="flex flex-wrap items-center justify-between gap-3">
      <!-- The zone applies to every automation, so it sits in the rim rather than as its own card. -->
      <Combobox bind:open={zoneOpen}>
        <ComboboxTrigger size="sm" class="w-auto max-w-72 text-xs text-muted-foreground">
          <span class="truncate">Time zone: {automations.zone?.effective ?? "…"}</span>
        </ComboboxTrigger>
        <ComboboxContent size="sm" align="start" class="w-72">
          <ComboboxInput placeholder="Search time zones" />
          <ComboboxList>
            <ComboboxEmpty>No time zone matches</ComboboxEmpty>
            <ComboboxGroup>
              {#each zones as z (z.value)}
                <ComboboxItem
                  value={z.value}
                  keywords={z.label.replaceAll("/", " ").replaceAll("_", " ")}
                  onclick={() => {
                    zoneOpen = false;
                    void changeZone(z.value);
                  }}
                >
                  {z.label}
                </ComboboxItem>
              {/each}
            </ComboboxGroup>
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <div class="flex gap-2">
        <Button type="button" variant="ghost" onclick={() => (editOpen = false)}>Cancel</Button>
        <Button type="submit" form="automation-form" disabled={saving || !name.trim() || (action === "recipe" && !prompt.trim())}>
          {editing === null ? "Create automation" : "Save"}
        </Button>
      </div>
    </DialogFooter>
  </DialogContent>
</Dialog>

<ConfirmDialog
  bind:open={deleteOpen}
  title={`Delete ${deleting?.name ?? "this automation"}?`}
  description="Its run history goes too."
  onconfirm={() => (deleting ? automations.remove(deleting.id) : undefined)}
/>
