<script lang="ts">
  import { getVersion } from "@tauri-apps/api/app";
  import { open as pickFolder } from "@tauri-apps/plugin-dialog";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import IconChevronLeft from "@tabler/icons-svelte-runes/icons/chevron-left";
  import IconMessageCircle from "@tabler/icons-svelte-runes/icons/message-circle";
  import IconCloud from "@tabler/icons-svelte-runes/icons/cloud";
  import IconCpu2 from "@tabler/icons-svelte-runes/icons/cpu-2";
  import IconCpu from "@tabler/icons-svelte-runes/icons/cpu";
  import IconAlertTriangle from "@tabler/icons-svelte-runes/icons/alert-triangle";
  import IconEyeClosed from "@tabler/icons-svelte-runes/icons/eye-closed";
  import IconFolder from "@tabler/icons-svelte-runes/icons/folder";
  import IconInfoCircle from "@tabler/icons-svelte-runes/icons/info-circle";
  import IconMicrophone from "@tabler/icons-svelte-runes/icons/microphone";
  import IconDeviceDesktop from "@tabler/icons-svelte-runes/icons/device-desktop";
  import IconMoon from "@tabler/icons-svelte-runes/icons/moon";
  import IconPalette from "@tabler/icons-svelte-runes/icons/palette";
  import IconPower from "@tabler/icons-svelte-runes/icons/power";
  import IconSettings from "@tabler/icons-svelte-runes/icons/settings";
  import IconShieldCheck from "@tabler/icons-svelte-runes/icons/shield-check";
  import IconSun from "@tabler/icons-svelte-runes/icons/sun";
  import IconLayoutGrid from "@tabler/icons-svelte-runes/icons/layout-grid";
  import { commands, type Theme } from "../../bindings";
  import { APP_URL } from "#lib/app-info.js";
  import { inTauri } from "#lib/env.js";
  import { general } from "#lib/general-settings.svelte.js";
  import { llm } from "#lib/llm.svelte.js";
  import { memory } from "#lib/memory-settings.svelte.js";
  import type { ModelUnloadTimeout } from "../../bindings";
  import type { Accelerator } from "#lib/memory-policy.js";
  import { withThemeReveal } from "#lib/theme.js";
  import { setInsetSurface } from "#lib/components/app/surface.js";
  import AssistantSettings from "#lib/components/app/assistant-settings.svelte";
  import EngineSettings from "#lib/components/app/engine-settings.svelte";
  import ConnectionsSettings from "#lib/components/app/connections-settings.svelte";
  import WebSettings from "#lib/components/app/web-settings.svelte";
  import SettingRow from "#lib/components/app/setting-row.svelte";
  import SettingsGroup from "#lib/components/app/settings-group.svelte";
  import SettingsSkeleton from "#lib/components/app/settings-skeleton.svelte";
  import { Alert, AlertDescription } from "@airlock/ui/components/ui/alert/index.js";
  import { Badge } from "@airlock/ui/components/ui/badge/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { Select, SelectContent, SelectItem, SelectTrigger } from "@airlock/ui/components/ui/select/index.js";
  import { Switch } from "@airlock/ui/components/ui/switch/index.js";
  import { ScrollArea } from "@airlock/ui/components/ui/scroll-area/index.js";
  import { ToggleGroup, ToggleGroupItem } from "@airlock/ui/components/ui/toggle-group/index.js";

  let version = $state("");
  // The tab lives in the URL, so other screens can link straight to Engine or Connections.
  const tab = $derived(page.url.searchParams.get("tab") ?? "general");
  const setTab = (v: string) => void goto(`?tab=${v}`, { replace: true });

  onMount(() => {
    void general.load();
    void llm.init();
    void memory.load();
    if (inTauri()) void getVersion().then((v) => (version = v));
  });

  async function chooseFolder(kind: "models" | "engines") {
    const dir = await pickFolder({ directory: true, multiple: false });
    if (typeof dir === "string") await llm.setFolder(kind, dir);
  }

  // Decision (product): same list and pane as Models, so the app has one way to browse. Each
  // section says in a few words what it holds, so nobody opens all six to find one switch.
  const sections = [
    { id: "general", label: "General", hint: "Theme, startup and memory", icon: IconSettings },
    { id: "assistant", label: "Assistant", hint: "How it answers and searches", icon: IconMessageCircle },
    { id: "engine", label: "Engine", hint: "How local models run", icon: IconCpu2 },
    { id: "connections", label: "Connections", hint: "Cloud accounts", icon: IconCloud },
    { id: "privacy", label: "Privacy", hint: "What leaves this computer", icon: IconShieldCheck },
    { id: "storage", label: "Storage", hint: "Where files are kept", icon: IconFolder },
  ];
  const picked = $derived(sections.some((x) => x.id === page.url.searchParams.get("tab")));
  const current = $derived(sections.find((x) => x.id === tab) ?? sections[0]);
  setInsetSurface();

  // Decision (product): this list is the product. Everything that can leave the computer is
  // named here, with when and where to, so "private" is something you can check.
  const boundary = $derived([
    { title: "Model search", detail: "Hugging Face, when you search. Your words are sent.", badge: "On request" },
    { title: "Model downloads", detail: "Hugging Face, when you press Download.", badge: "On request" },
    { title: "Engine downloads", detail: "GitHub, when you press Install.", badge: "On request" },
    { title: "Web searches", detail: "The search tool you added a key for (Firecrawl first), when the assistant searches. Your query is sent.", badge: "On request" },
    { title: "Web pages", detail: "Read on this computer by Firecrawl Local, unless you chose another reader.", badge: "On request" },
    { title: "Chats, notes and recordings", detail: "Stays on this computer.", badge: "Never leaves" },
    {
      title: "Linked accounts",
      detail: "Cloudflare, only when you choose one of its models or an automation step uses it. Private library items are never sent.",
      badge: "When you choose",
    },
    {
      title: "Update checks",
      detail: "GitHub. Version number only.",
      badge: general.updateChecks && !general.updateChecksLocked ? "On" : "Off",
    },
  ]);

  const idleOptions = [
    { value: "0", label: "Keep loaded" },
    { value: "5", label: "After 5 minutes idle" },
    { value: "15", label: "After 15 minutes idle" },
    { value: "30", label: "After 30 minutes idle" },
  ];
  const speechUnloadOptions: { value: ModelUnloadTimeout; label: string }[] = [
    { value: "never", label: "Keep loaded" },
    { value: "sec_15", label: "After 15 seconds" },
    { value: "min_2", label: "After 2 minutes" },
    { value: "min_5", label: "After 5 minutes" },
    { value: "min_10", label: "After 10 minutes" },
    { value: "min_15", label: "After 15 minutes" },
    { value: "hour_1", label: "After 1 hour" },
    { value: "immediately", label: "Right after each dictation" },
  ];
  const acceleratorOptions: { value: Accelerator; label: string }[] = [
    { value: "auto", label: "Automatic" },
    { value: "cpu", label: "CPU (keeps the GPU free for chat)" },
    { value: "gpu", label: "GPU" },
  ];

  const folders = $derived(
    llm.paths
      ? [
          { kind: "models" as const, title: "Models folder", path: llm.paths.models_dir, custom: llm.paths.models_custom },
          { kind: "engines" as const, title: "Engines folder", path: llm.paths.engines_dir, custom: llm.paths.engines_custom },
        ]
      : [],
  );
</script>

<div class="@container flex h-full flex-col bg-(--sidebar)">
  <header class="flex h-12 shrink-0 items-center px-5">
    <h1 class="text-base font-semibold">Settings</h1>
  </header>

  <div class="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-3 px-3 pb-3 @3xl:grid-cols-[minmax(14rem,17rem)_minmax(0,1fr)]">
    <nav class="min-h-0 flex-col gap-1 px-1 pt-1 {picked ? 'hidden @3xl:flex' : 'flex'}" aria-label="Settings sections">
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
      <Button size="sm" variant="ghost" class="-ms-2 mb-1 w-fit gap-1 @3xl:hidden" onclick={() => goto("/settings", { replace: true })}>
        <IconChevronLeft size={16} />All settings
      </Button>
      <h2 class="text-lg font-semibold tracking-[-0.01em]">{current.label}</h2>
      <p class="text-sm text-muted-foreground">{current.hint}</p>
    </div>

    {#if !inTauri()}
      <Alert variant="info"><IconInfoCircle size={18} />
        <AlertDescription>
          Browser preview. Settings are not saved.
        </AlertDescription>
      </Alert>
    {/if}

    {#if general.error}
      <Alert variant="destructive"><IconAlertTriangle size={18} /><AlertDescription>{general.error}</AlertDescription></Alert>
    {/if}

    {#if !general.loaded}
      <SettingsSkeleton groups={2} rows={3} />
    {:else}

          {#if tab === "general"}
<SettingsGroup id="general" icon={IconPalette} title="Appearance and startup">
            <SettingRow icon={IconPalette} title="Theme">
              <ToggleGroup
                label="Theme"
                value={general.theme}
                onValueChange={(v) => {
                  if (typeof v === "string" && v) withThemeReveal(() => void general.setTheme(v as Theme));
                }}
              >
                <ToggleGroupItem value="system" aria-label="System"><IconDeviceDesktop size={16} /></ToggleGroupItem>
                <ToggleGroupItem value="light" aria-label="Light"><IconSun size={16} /></ToggleGroupItem>
                <ToggleGroupItem value="dark" aria-label="Dark"><IconMoon size={16} /></ToggleGroupItem>
              </ToggleGroup>
            </SettingRow>
            <SettingRow icon={IconPower} title="Start at login" description="So dictation is always ready.">
              <Switch aria-label="Start at login" checked={general.autostart} onCheckedChange={(v) => general.setAutostart(v)} />
            </SettingRow>
            <SettingRow icon={IconEyeClosed} title="Start hidden">
              <Switch aria-label="Start hidden" checked={general.startHidden} onCheckedChange={(v) => general.setStartHidden(v)} />
            </SettingRow>
            <SettingRow icon={IconLayoutGrid} title="Tray icon">
              <Switch aria-label="Tray icon" checked={general.showTray} onCheckedChange={(v) => general.setShowTray(v)} />
            </SettingRow>
          </SettingsGroup>

          {/if}
{#if tab === "general"}
<SettingsGroup
  id="memory"
  icon={IconCpu}
  title="Memory" description="Shared by chat and dictation."
>
  <SettingRow icon={IconCpu} title="Free chat model memory" description="It reloads on your next message.">
    <Select
      items={idleOptions}
      bind:value={() => String(memory.idleMinutes), (v) => void memory.setResidency(Number(v), memory.unloadWhenHidden)}
    >
      <SelectTrigger class="w-52">
        <span class="truncate">{idleOptions.find((o) => o.value === String(memory.idleMinutes))?.label ?? `After ${memory.idleMinutes} minutes idle`}</span>
      </SelectTrigger>
      <SelectContent align="end">
        {#each idleOptions as o (o.value)}<SelectItem value={o.value}>{o.label}</SelectItem>{/each}
      </SelectContent>
    </Select>
  </SettingRow>
  <SettingRow icon={IconCpu} title="Unload when the window is hidden" description="After 30 seconds hidden.">
    <Switch
      aria-label="Unload when the window is hidden"
      checked={memory.unloadWhenHidden}
      onCheckedChange={(v) => memory.setResidency(memory.idleMinutes, v)}
    />
  </SettingRow>
  <SettingRow icon={IconMicrophone} title="Free speech model memory" description="It reloads on your next dictation.">
    <Select
      items={speechUnloadOptions}
      bind:value={() => memory.speechUnload, (v) => void memory.setSpeechUnload(v as ModelUnloadTimeout)}
    >
      <SelectTrigger class="w-52">
        <span class="truncate">{speechUnloadOptions.find((o) => o.value === memory.speechUnload)?.label ?? "Choose when"}</span>
      </SelectTrigger>
      <SelectContent align="end">
        {#each speechUnloadOptions as o (o.value)}<SelectItem value={o.value}>{o.label}</SelectItem>{/each}
      </SelectContent>
    </Select>
  </SettingRow>
  <SettingRow
    title="Speech processing"
    description={memory.gpuNames.length > 0
      ? `Where dictation runs. A short phrase takes about a second on the CPU. Your GPU: ${memory.gpuNames.join(", ")}.`
      : "Where dictation runs. A short phrase takes about a second on the CPU."}
  >
    <Select
      items={acceleratorOptions}
      bind:value={() => memory.accelerator, (v) => void memory.setAccelerator(v as Accelerator)}
    >
      <SelectTrigger class="w-52">
        <span class="truncate">{acceleratorOptions.find((o) => o.value === memory.accelerator)?.label}</span>
      </SelectTrigger>
      <SelectContent align="end">
        {#each acceleratorOptions as o (o.value)}<SelectItem value={o.value}>{o.label}</SelectItem>{/each}
      </SelectContent>
    </Select>
  </SettingRow>
  <p class="pb-3 text-sm text-muted-foreground text-pretty">
    Cleanup needs the chat model loaded.
  </p>
</SettingsGroup>
{/if}
{#if tab === "assistant"}
<AssistantSettings />
<WebSettings />
{/if}
{#if tab === "engine"}
<EngineSettings />
{/if}
{#if tab === "connections"}
<ConnectionsSettings />
{/if}
{#if tab === "privacy"}
<SettingsGroup id="privacy">
            {#each boundary as item (item.title)}
              <SettingRow title={item.title} description={item.detail}>
                <Badge variant={item.badge === "Never leaves" ? "success" : "secondary"}>{item.badge}</Badge>
              </SettingRow>
            {/each}
            <SettingRow
              title="Check for updates"
              description={general.updateChecksLocked ? "Turned off by system configuration." : "Look for new versions of Airlock."}
            >
              <Switch
                aria-label="Check for updates"
                checked={general.updateChecks && !general.updateChecksLocked}
                disabled={general.updateChecksLocked}
                onCheckedChange={(v) => general.setUpdateChecks(v)}
              />
            </SettingRow>
          </SettingsGroup>

          {/if}
{#if tab === "storage"}
<SettingsGroup id="storage">
            {#each folders as row (row.kind)}
              <SettingRow title={row.title} description={row.path}>
                <div class="flex gap-2">
                  <Button size="sm" variant="secondary" onclick={() => chooseFolder(row.kind)}>
                    <IconFolder size={16} />Change
                  </Button>
                  {#if row.custom}
                    <Button size="sm" variant="ghost" onclick={() => llm.setFolder(row.kind, null)}>Reset</Button>
                  {/if}
                </div>
              </SettingRow>
            {:else}
              <SettingRow title="Folders">
                <span></span>
              </SettingRow>
            {/each}
            <SettingRow icon={IconFolder} title="Open data folder" description="Chats, files and settings.">
              <Button size="sm" variant="secondary" onclick={() => commands.openAppDataDir()}>Open</Button>
            </SettingRow>
          </SettingsGroup>

          {/if}
{#if tab === "general"}
<SettingsGroup id="about" icon={IconInfoCircle} title="About">
            <SettingRow title="Airlock">
              <Badge variant="secondary">{version ? `v${version}` : "Preview"}</Badge>
            </SettingRow>
            <SettingRow title="Website" description={APP_URL.replace("https://", "")}>
              <Button size="sm" variant="secondary" onclick={() => openUrl(APP_URL)}>Open</Button>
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
