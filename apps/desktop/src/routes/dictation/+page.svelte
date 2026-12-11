<script lang="ts">
  import { onMount } from "svelte";
  import IconChevronLeft from "@tabler/icons-svelte-runes/icons/chevron-left";
  import IconCircleCheck from "@tabler/icons-svelte-runes/icons/circle-check";
  import IconClipboard from "@tabler/icons-svelte-runes/icons/clipboard";
  import IconAlertTriangle from "@tabler/icons-svelte-runes/icons/alert-triangle";
  import IconEraser from "@tabler/icons-svelte-runes/icons/eraser";
  import IconHistory from "@tabler/icons-svelte-runes/icons/history";
  import IconInfoCircle from "@tabler/icons-svelte-runes/icons/info-circle";
  import IconKeyboard from "@tabler/icons-svelte-runes/icons/keyboard";
  import IconWand from "@tabler/icons-svelte-runes/icons/wand";
  import IconMicrophone2 from "@tabler/icons-svelte-runes/icons/microphone-2";
  import IconMicrophone from "@tabler/icons-svelte-runes/icons/microphone";
  import IconPlayerPlay from "@tabler/icons-svelte-runes/icons/player-play";
  import IconScissors from "@tabler/icons-svelte-runes/icons/scissors";
  import IconAdjustments from "@tabler/icons-svelte-runes/icons/adjustments";
  import IconShieldCheck from "@tabler/icons-svelte-runes/icons/shield-check";
  import IconMusic from "@tabler/icons-svelte-runes/icons/music";
  import IconWaveSine from "@tabler/icons-svelte-runes/icons/wave-sine";
  import IconListDetails from "@tabler/icons-svelte-runes/icons/list-details";
  import IconUpload from "@tabler/icons-svelte-runes/icons/upload";
  import IconVolumeOff from "@tabler/icons-svelte-runes/icons/volume-off";
  import IconAppWindow from "@tabler/icons-svelte-runes/icons/app-window";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import {
    commands,
    type AutoSubmitKey,
    type ClipboardHandling,
    type OverlayPosition,
    type OverlayStyle,
    type PasteMethod,
    type ShortcutActivation,
  } from "../../bindings";
  import { inTauri } from "#lib/env.js";
  import { memory } from "#lib/memory-settings.svelte.js";
  import { speech } from "#lib/speech.svelte.js";
  import { dictation } from "#lib/settings.svelte.js";
  import DictationOrb from "#lib/components/app/dictation-orb.svelte";
  import FileTranscribe from "#lib/components/app/file-transcribe.svelte";
  import HistoryList from "#lib/components/app/history-list.svelte";
  import SettingRow from "#lib/components/app/setting-row.svelte";
  import { setInsetSurface } from "#lib/components/app/surface.js";
  import SettingsGroup from "#lib/components/app/settings-group.svelte";
  import SettingsSkeleton from "#lib/components/app/settings-skeleton.svelte";
  import { Alert, AlertDescription } from "@airlock/ui/components/ui/alert/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { Progress } from "@airlock/ui/components/ui/progress/index.js";
  import { Select, SelectContent, SelectItem, SelectTrigger } from "@airlock/ui/components/ui/select/index.js";
  import { ShortcutRecorder } from "@airlock/ui/components/ui/shortcut-recorder/index.js";
  import { Switch } from "@airlock/ui/components/ui/switch/index.js";
  import { ScrollArea } from "@airlock/ui/components/ui/scroll-area/index.js";
  import { CopyButton } from "@airlock/ui/components/ui/copy-button/index.js";
  import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@airlock/ui/components/ui/collapsible/index.js";
  import { TagInput } from "@airlock/ui/components/ui/tag-input/index.js";
  import { Textarea } from "@airlock/ui/components/ui/textarea/index.js";
  import { isMac } from "#lib/dictation/access.js";

  // Decision (product): people open this to set talking-to-text up once, check it works, and
  // later find what they said. Same list and pane as Settings: Overview holds setup and the try
  // box together (set up once, then try), History and Files are where words come back.
  const sections = [
    { id: "overview", label: "Overview", hint: "Set up and try it", icon: IconMicrophone },
    { id: "history", label: "History", hint: "Everything you said", icon: IconHistory },
    { id: "files", label: "Transcribe a file", hint: "Audio or video to text", icon: IconUpload },
    { id: "options", label: "Options", hint: "Overlay, output and words", icon: IconAdjustments },
  ];
  const picked = $derived(sections.some((x) => x.id === page.url.searchParams.get("tab")));
  const current = $derived(sections.find((x) => x.id === page.url.searchParams.get("tab")) ?? sections[0]);
  const tab = $derived(current.id);
  const setTab = (id: string) => void goto(`?tab=${id}`, { replace: true });
  setInsetSurface();

  const activations: { value: ShortcutActivation; label: string }[] = [
    { value: "hold_or_toggle", label: "Hold or tap" },
    { value: "push_to_talk", label: "Hold to talk" },
    { value: "toggle", label: "Press to start and stop" },
  ];
  const overlays: { value: OverlayStyle; label: string }[] = [
    { value: "minimal", label: "Minimal pill" },
    { value: "live", label: "Live transcript" },
    { value: "none", label: "Hidden" },
  ];

  const paste = isMac() ? "Cmd+V" : "Ctrl+V";
  const pasteMethods: { value: PasteMethod; label: string }[] = [
    { value: "ctrl_v", label: `Paste (${paste})` },
    { value: "direct", label: "Type it directly" },
    { value: "shift_insert", label: "Paste (Shift+Insert)" },
    { value: "ctrl_shift_v", label: "Paste (Ctrl+Shift+V)" },
    { value: "none", label: "Do not paste" },
  ];
  const clipboardOptions: { value: ClipboardHandling; label: string }[] = [
    { value: "dont_modify", label: "Put my clipboard back" },
    { value: "copy_to_clipboard", label: "Leave the text on my clipboard" },
  ];
  const positions: { value: OverlayPosition; label: string }[] = [
    { value: "bottom", label: "Bottom of the screen" },
    { value: "top", label: "Top of the screen" },
  ];
  const submitKeys: { value: AutoSubmitKey; label: string }[] = [
    { value: "enter", label: "Enter" },
    { value: "ctrl_enter", label: "Ctrl+Enter" },
    ...(isMac() ? [{ value: "cmd_enter" as AutoSubmitKey, label: "Cmd+Enter" }] : []),
  ];

  // The newest dictation (not a transcribed file), shown from History so it never depends on a
  // paste landing in this window.
  const latest = $derived(speech.history.find((h) => !speech.fileJobs.includes(h.id)));
  const latestText = $derived(latest ? latest.post_processed_text || latest.transcription_text : "");

  const mics = $derived([
    { value: "Default", label: "System default" },
    ...speech.mics.filter((m) => !m.is_default).map((m) => ({ value: m.name, label: m.name })),
  ]);
  const setup = $derived(speech.setupModel);
  const setupProgress = $derived(setup ? speech.progress[setup.id] : undefined);
  const mb = (b: number) => `${Math.round(b / 1_048_576)} MB`;
  const size = (m: number) => (m >= 1024 ? `${(m / 1024).toFixed(1)} GB` : `${Math.round(m)} MB`);

  onMount(() => {
    void dictation.load();
    void speech.init();
    void memory.load();
  });
</script>

<div class="@container flex h-full flex-col bg-(--sidebar)">
  <header class="flex h-12 shrink-0 items-center px-5">
    <h1 class="text-base font-semibold">Dictation</h1>
  </header>

  <div class="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-3 px-3 pb-3 @3xl:grid-cols-[minmax(14rem,17rem)_minmax(0,1fr)]">
    <nav class="min-h-0 flex-col gap-1 px-1 pt-1 {picked ? 'hidden @3xl:flex' : 'flex'}" aria-label="Dictation sections">
      {#each sections as s (s.id)}
        <button
          type="button"
          aria-current={current.id === s.id ? "page" : undefined}
          onclick={() => setTab(s.id)}
          class="flex w-full min-w-0 items-center gap-3 rounded-xl px-2.5 py-2 text-start outline-none transition-colors duration-150 hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-background dark:aria-[current=page]:bg-card"
        >
          <span class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-foreground/[0.06] text-muted-foreground"><s.icon size={16} /></span>
          <span class="flex min-w-0 flex-col gap-0.5">
            <span class="truncate text-sm font-medium">{s.label}</span>
            <span class="truncate text-xs text-muted-foreground">{s.hint}</span>
          </span>
        </button>
      {/each}
    </nav>

    <section class="min-h-0 flex-col overflow-hidden rounded-2xl bg-background dark:bg-card {picked ? 'flex' : 'hidden @3xl:flex'}" aria-label={current.label}>
      {#key current.id}
      <ScrollArea maxHeight="100%" scrollbar="hover" class="min-h-0 flex-1">
  <main class="flex max-w-3xl flex-col gap-8 px-6 pt-5 pb-8">
    <div class="flex flex-col gap-1">
      <Button size="sm" variant="ghost" class="-ms-2 mb-1 w-fit gap-1 @3xl:hidden" onclick={() => goto("/dictation", { replace: true })}>
        <IconChevronLeft size={16} />All sections
      </Button>
      <h2 class="text-lg font-semibold tracking-[-0.01em]">{current.label}</h2>
      <p class="text-sm text-muted-foreground">{current.hint}</p>
    </div>

    {#if !inTauri()}
      <Alert variant="info"><IconInfoCircle size={18} />
        <AlertDescription>Browser preview. Settings are not saved.</AlertDescription>
      </Alert>
    {/if}
    {#if dictation.error || speech.error}
      <Alert variant="destructive"><IconAlertTriangle size={18} /><AlertDescription>{dictation.error ?? speech.error}</AlertDescription></Alert>
    {/if}

    {#if inTauri() && (!dictation.loaded || !speech.loaded) && !dictation.error}
      <SettingsSkeleton groups={3} rows={2} />
    {:else}
      {#if tab === "history"}
        <HistoryList />
      {:else if tab === "files"}
        <FileTranscribe />
      {:else if tab === "options"}
        <SettingsGroup icon={IconMicrophone} title="While you speak">
          <SettingRow icon={IconAppWindow} title="Recording overlay">
            <Select items={overlays} bind:value={() => dictation.overlayStyle, (v) => dictation.setOverlayStyle(v as OverlayStyle)}>
              <SelectTrigger class="w-52"><span class="truncate">{overlays.find((o) => o.value === dictation.overlayStyle)?.label}</span></SelectTrigger>
              <SelectContent align="end">{#each overlays as o (o.value)}<SelectItem value={o.value}>{o.label}</SelectItem>{/each}</SelectContent>
            </Select>
          </SettingRow>
          <SettingRow icon={IconAppWindow} title="Overlay position">
            <Select items={positions} bind:value={() => dictation.overlayPosition, (v) => dictation.setOverlayPosition(v as OverlayPosition)}>
              <SelectTrigger class="w-52"><span class="truncate">{positions.find((o) => o.value === dictation.overlayPosition)?.label}</span></SelectTrigger>
              <SelectContent align="end">{#each positions as o (o.value)}<SelectItem value={o.value}>{o.label}</SelectItem>{/each}</SelectContent>
            </Select>
          </SettingRow>
          <SettingRow icon={IconVolumeOff} title="Mute other sound" description="So music does not reach the microphone.">
            <Switch aria-label="Mute other sound while dictating" checked={dictation.muteWhileRecording} onCheckedChange={(v) => dictation.setMute(v)} />
          </SettingRow>
          <SettingRow icon={IconWand} title="Clean up with a model" description="Fixes punctuation and filler words.">
            <Switch aria-label="Clean up with a model" checked={dictation.cleanupWithLlm} onCheckedChange={(v) => dictation.setCleanup(v)} />
          </SettingRow>
        </SettingsGroup>

        <SettingsGroup icon={IconKeyboard} title="Text output">
          <SettingRow icon={IconKeyboard} title="Press a key after inserting" description="Handy for chat boxes.">
            <Switch aria-label="Press a key after inserting" checked={dictation.autoSubmit} onCheckedChange={(v) => dictation.setAutoSubmit(v)} />
          </SettingRow>
          {#if dictation.autoSubmit}
            <SettingRow icon={IconKeyboard} title="Which key">
              <Select items={submitKeys} bind:value={() => dictation.autoSubmitKey, (v) => dictation.setAutoSubmitKey(v as AutoSubmitKey)}>
              <SelectTrigger class="w-40"><span class="truncate">{submitKeys.find((o) => o.value === dictation.autoSubmitKey)?.label}</span></SelectTrigger>
              <SelectContent align="end">{#each submitKeys as o (o.value)}<SelectItem value={o.value}>{o.label}</SelectItem>{/each}</SelectContent>
            </Select>
            </SettingRow>
          {/if}
          <SettingRow icon={IconListDetails} title="Add a space after" description="So the next one does not run on.">
            <Switch aria-label="Add a space after each dictation" checked={dictation.appendTrailingSpace} onCheckedChange={(v) => dictation.setTrailingSpace(v)} />
          </SettingRow>
        </SettingsGroup>

        <SettingsGroup icon={IconWaveSine} title="Your words">
          <SettingRow icon={IconEraser} title="Remove filler words" description="Drops um, uh and the like.">
            <Switch aria-label="Remove filler words" checked={dictation.fillerWords} onCheckedChange={(v) => dictation.setFillerWords(v)} />
          </SettingRow>
          <div class="flex flex-col gap-2 py-3">
            <div>
              <div class="text-sm font-medium">Custom words</div>
              <div class="text-xs text-muted-foreground">Names and terms to spell the way you want. Press Enter after each.</div>
            </div>
            <TagInput
              label="Custom words"
              placeholder="Add a word"
              bind:tags={() => dictation.customWords, (v) => void dictation.setCustomWords(v)}
            />
          </div>
        </SettingsGroup>

        <Collapsible>
          <CollapsibleTrigger class="px-1 text-sm text-muted-foreground underline underline-offset-2">Advanced</CollapsibleTrigger>
          <CollapsibleContent>
            <div class="pt-3">
              <SettingsGroup title="Advanced" description="Leave on unless troubleshooting.">
                  <SettingRow icon={IconKeyboard} title="How to insert text" description="Try another if an app ignores the default.">
                    <Select items={pasteMethods} bind:value={() => dictation.pasteMethod, (v) => dictation.setPasteMethod(v as PasteMethod)}>
                      <SelectTrigger class="w-52"><span class="truncate">{pasteMethods.find((o) => o.value === dictation.pasteMethod)?.label}</span></SelectTrigger>
                      <SelectContent align="end">{#each pasteMethods as o (o.value)}<SelectItem value={o.value}>{o.label}</SelectItem>{/each}</SelectContent>
                    </Select>
                  </SettingRow>
                  <SettingRow icon={IconClipboard} title="Clipboard" description="Keep your own clipboard after pasting.">
                    <Select items={clipboardOptions} bind:value={() => dictation.clipboardHandling, (v) => dictation.setClipboardHandling(v as ClipboardHandling)}>
                      <SelectTrigger class="w-52"><span class="truncate">{clipboardOptions.find((o) => o.value === dictation.clipboardHandling)?.label}</span></SelectTrigger>
                      <SelectContent align="end">{#each clipboardOptions as o (o.value)}<SelectItem value={o.value}>{o.label}</SelectItem>{/each}</SelectContent>
                    </Select>
                  </SettingRow>
                <SettingRow icon={IconMusic} title="Skip silence">
                  <Switch aria-label="Skip silence" checked={dictation.vad} onCheckedChange={(v) => dictation.setVad(v)} />
                </SettingRow>
                <SettingRow icon={IconScissors} title="Split long recordings" description="Faster and more accurate.">
                  <Switch aria-label="Split long recordings" checked={dictation.longFormChunking} onCheckedChange={(v) => dictation.setLongFormChunking(v)} />
                </SettingRow>
              </SettingsGroup>
            </div>
          </CollapsibleContent>
        </Collapsible>
      {:else}
        {#if speech.needsAccess}
          <section class="flex flex-col gap-4 rounded-2xl bg-muted/60 p-5 dark:bg-muted/40">
            <header class="flex items-start gap-3">
              <span class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-warning/15 text-warning-strong">
                <IconShieldCheck size={20} />
              </span>
              <div class="min-w-0">
                <h2 class="text-base">Allow Airlock to listen and type</h2>
                <p class="mt-0.5 text-sm text-muted-foreground text-pretty">
                  Allow access so the shortcut and microphone work.
                </p>
              </div>
            </header>
            <ul class="flex flex-col gap-2">
              {#each [{ key: "accessibility" as const, title: "Accessibility", detail: "Lets Airlock see your shortcut and type the text for you." }, { key: "microphone" as const, title: "Microphone", detail: "Lets Airlock hear you while you hold the shortcut." }] as p (p.key)}
                <li class="flex items-center justify-between gap-4 rounded-xl bg-background px-4 py-3 dark:bg-card">
                  <div class="min-w-0">
                    <div class="text-sm font-medium">{p.title}</div>
                    <div class="text-sm text-muted-foreground">{p.detail}</div>
                  </div>
                  {#if speech.access[p.key]}
                    <span class="flex items-center gap-1.5 text-sm text-success-strong"><IconCircleCheck size={18} />Allowed</span>
                  {:else}
                    <Button size="sm" onclick={() => speech.allow(p.key)}>Allow</Button>
                  {/if}
                </li>
              {/each}
            </ul>
          </section>
        {/if}

        {#if speech.needsSetup && setup}
          <section class="flex flex-col gap-4 rounded-2xl bg-muted/60 p-5 dark:bg-muted/40">
            <header class="flex items-start gap-3">
              <span class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <IconMicrophone size={20} />
              </span>
              <div class="min-w-0">
                <h2 class="text-base">Set up dictation</h2>
                <p class="mt-0.5 text-sm text-muted-foreground text-pretty">
                  Dictation needs a speech model ({setup.name}, {size(setup.size_mb)}). It downloads once, then works
                  offline in any app.
                </p>
              </div>
            </header>
            {#if speech.settingUp}
              <Progress
                value={setupProgress?.percentage ?? 0}
                indeterminate={!setupProgress || setupProgress.total === 0}
                helper={setupProgress ? `${mb(setupProgress.downloaded)} of ${mb(setupProgress.total)}` : "Starting"}
              />
            {:else}
              <div class="flex flex-wrap gap-2">
                <Button onclick={() => speech.runSetup()}>Set up for me ({size(setup.size_mb)})</Button>
              </div>
            {/if}
          </section>
        {/if}

        <!-- Trying it comes first: once set up, this is why people come back. -->
        <section class="flex flex-col gap-3 rounded-2xl bg-muted/60 p-4 dark:bg-muted/40">
          <div class="flex items-center gap-4">
            <DictationOrb hint={dictation.shortcut ? `Hold ${dictation.shortcut} and speak` : "Set a shortcut below"} />
          </div>
          <Textarea placeholder="Click here, hold your shortcut and speak. Your words appear here." rows={3} aria-label="Try dictation here" />
          {#if speech.lastRun}
            {@const r = speech.lastRun}
            <p class="px-1 text-xs text-muted-foreground tabular-nums">
              Last time: {r.audioSeconds.toFixed(1)} s of speech, ready in {r.waitSeconds.toFixed(2)} s
              ({r.waitSeconds > 0 ? (r.audioSeconds / r.waitSeconds).toFixed(1) : "many"}x real time) on
              {memory.accelerator === "cpu" ? "the CPU" : memory.accelerator === "gpu" ? "the GPU" : "the automatic choice"}.
            </p>
          {/if}
        </section>

        {#if latestText}
          <section class="flex items-start justify-between gap-3 rounded-2xl bg-muted/60 p-4 dark:bg-muted/40">
            <div class="min-w-0">
              <div class="text-xs font-medium text-muted-foreground">Latest dictation</div>
              <p class="mt-1 text-sm text-pretty whitespace-pre-wrap">{latestText}</p>
            </div>
            <CopyButton text={latestText} iconOnly label="Copy text" />
          </section>
        {/if}

        <SettingsGroup icon={IconWaveSine} title="Setup" description="Set once. Change any time.">
          <SettingRow
            icon={IconWaveSine}
            title="Speech model"
            description={speech.models.find((m) => m.id === speech.current)?.name ?? "Choose one to start dictating."}
          >
            <Button size="sm" variant="secondary" href="/models?type=dictation">{speech.current ? "Change" : "Choose"}</Button>
          </SettingRow>
          <SettingRow icon={IconMicrophone2} title="Microphone" description={speech.micBlocked ? "Blocked by Windows." : undefined}>
            <Select items={mics} bind:value={() => speech.mic, (v) => void speech.setMic(v as string)}>
              <SelectTrigger class="w-52"><span class="truncate">{mics.find((m) => m.value === speech.mic)?.label ?? speech.mic}</span></SelectTrigger>
              <SelectContent align="end">
                {#each mics as m (m.value)}<SelectItem value={m.value}>{m.label}</SelectItem>{/each}
              </SelectContent>
            </Select>
          </SettingRow>
          {#if speech.micBlocked}
            <div class="pb-3">
              <Alert variant="warning"><IconAlertTriangle size={18} />
                <AlertDescription>
                  Windows is blocking the microphone.
                  <span class="mt-2 flex gap-2">
                    <Button size="sm" variant="secondary" onclick={() => commands.openMicrophonePrivacySettings()}>Open privacy settings</Button>
                    <Button size="sm" variant="ghost" onclick={() => speech.refreshPermission()}>Check again</Button>
                  </span>
                </AlertDescription>
              </Alert>
            </div>
          {/if}
          <SettingRow icon={IconKeyboard} title="Shortcut">
            <ShortcutRecorder label="Dictation shortcut" value={dictation.shortcut} defaultValue="ctrl+space" onValueChange={(v) => dictation.setShortcut(v)} />
          </SettingRow>
          <SettingRow icon={IconPlayerPlay} title="Activation" description="How the shortcut starts and stops listening.">
            <Select items={activations} bind:value={() => dictation.activation, (v) => dictation.setActivation(v as ShortcutActivation)}>
              <SelectTrigger class="w-52"><span class="truncate">{activations.find((a) => a.value === dictation.activation)?.label}</span></SelectTrigger>
              <SelectContent align="end">
                {#each activations as a (a.value)}<SelectItem value={a.value}>{a.label}</SelectItem>{/each}
              </SelectContent>
            </Select>
          </SettingRow>
        </SettingsGroup>
      {/if}
    {/if}
  </main>
      </ScrollArea>
      {/key}
    </section>
  </div>
</div>
