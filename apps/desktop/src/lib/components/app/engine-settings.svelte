<script lang="ts">
  import IconCpu2 from "@tabler/icons-svelte-runes/icons/cpu-2";
  import IconAlertTriangle from "@tabler/icons-svelte-runes/icons/alert-triangle";
  import IconTrash from "@tabler/icons-svelte-runes/icons/trash";
  import type { Backend, EngineStatus } from "../../../bindings";
  import { inTauri } from "#lib/env.js";
  import { formatBytes } from "#lib/format.js";
  import { llm } from "#lib/llm.svelte.js";
  import ConfirmDialog from "#lib/components/app/confirm-dialog.svelte";
  import DownloadProgress from "#lib/components/app/download-progress.svelte";
  import EngineTuning from "#lib/components/app/engine-tuning.svelte";
  import SplitAction from "#lib/components/app/split-action.svelte";
  import SettingRow from "#lib/components/app/setting-row.svelte";
  import SettingsGroup from "#lib/components/app/settings-group.svelte";
  import SettingsSkeleton from "#lib/components/app/settings-skeleton.svelte";
  import StateView from "#lib/components/app/state-view.svelte";
  import { Alert, AlertDescription } from "@airlock/ui/components/ui/alert/index.js";
  import { Button } from "@airlock/ui/components/ui/button/index.js";

  // Decision (product): the engine is a one-time machine choice, so it sits in Settings, not
  // next to the models. Automatic stays the default; picking one by hand is the exception.
  let removing = $state<EngineStatus | null>(null);
  let confirmOpen = $state(false);

  const installed = $derived(llm.engines.filter((e) => e.installed));
  const running = $derived(llm.engine.state === "ready" ? llm.engine.backend : null);

  function status(e: EngineStatus) {
    const parts = [formatBytes(e.size_bytes)];
    if (running === e.backend) parts.push("running now");
    else if (e.installed && llm.enginePref === e.backend) parts.push("your choice");
    else if (e.installed) parts.push("installed");
    if (e.recommended) parts.push("recommended for this computer");
    return parts.join(", ").replace(/^./, (c) => c.toUpperCase());
  }
</script>

<SettingsGroup
  id="engine"
  icon={IconCpu2}
  title="Engines"
  description={installed.length > 1 && llm.enginePref === "auto" ? "Automatic picks the fastest one installed." : "Runs local models on this computer."}
>
  {#if !llm.loaded && inTauri()}
    <SettingsSkeleton groups={1} rows={2} />
  {:else if llm.engines.length === 0}
    <StateView icon={IconCpu2} tone="warning" title="No engine for this system" description="Airlock has no engine build for this system yet." />
  {:else}
    {#each llm.engines as e (e.backend)}
      {@const dl = llm.downloads[`engine:${e.backend}`]}
      <SettingRow title={e.label} description={status(e)}>
        <div class="flex items-center gap-1.5">
          {#if dl}
            <Button size="sm" variant="secondary" onclick={() => llm.cancelEngineInstall(e.backend as Backend)}>Cancel</Button>
          {:else if e.installed}
            {#if installed.length > 1 && llm.enginePref !== e.backend}
              <SplitAction
                variant="secondary"
                onclick={() => llm.setEnginePref(e.backend as Backend)}
                items={[{ label: "Remove", icon: IconTrash, destructive: true, onselect: () => ((removing = e), (confirmOpen = true)) }]}
              >Use this</SplitAction>
            {:else}
              <Button size="sm" variant="ghost" onclick={() => ((removing = e), (confirmOpen = true))}>Remove</Button>
            {/if}
          {:else}
            <Button size="sm" variant={e.recommended ? "default" : "secondary"} onclick={() => llm.installEngine(e.backend as Backend)}>Install</Button>
          {/if}
        </div>
      </SettingRow>
      {#if dl}
        <div class="pb-3">
          <DownloadProgress compact title={e.label} downloaded={dl.downloaded} total={dl.total} bytesPerSecond={dl.bytesPerSecond} phase={dl.phase} />
        </div>
      {/if}
    {/each}
    {#if installed.length > 1 && llm.enginePref !== "auto"}
      <SettingRow title="Pick automatically" description="Let Airlock choose the fastest engine on each load.">
        <Button size="sm" variant="secondary" onclick={() => llm.setEnginePref("auto")}>Use automatic</Button>
      </SettingRow>
    {/if}
  {/if}
</SettingsGroup>

{#if llm.engine.state === "failed"}
  <Alert variant="destructive"><IconAlertTriangle size={18} />
    <AlertDescription>The engine stopped: {llm.engine.reason} Load the model again, or pick a different engine above.</AlertDescription>
  </Alert>
{/if}

<EngineTuning />

<ConfirmDialog
  bind:open={confirmOpen}
  title={`Remove ${removing?.label ?? "this engine"}?`}
  description={`It frees ${removing ? formatBytes(removing.size_bytes) : ""} of disk.${installed.length <= 1 ? " Local models cannot run until an engine is installed again." : ""}`}
  confirmLabel="Remove"
  onconfirm={() => (removing ? llm.removeEngine(removing.backend as Backend) : undefined)}
/>
