<script lang="ts">
  import IconCloud from "@tabler/icons-svelte-runes/icons/cloud";
  import IconFileText from "@tabler/icons-svelte-runes/icons/file-text";
  import IconMicrophone2 from "@tabler/icons-svelte-runes/icons/microphone-2";
  import type { Component } from "svelte";
  import { BRANDS, brandFor, type Brand } from "#lib/brands.js";
  import BrandMark from "#lib/components/app/brand/brand-mark.svelte";
  import { explore } from "#lib/explore.svelte.js";
  import { formatBytes } from "#lib/format.js";
  import { formatCount, formatParams } from "#lib/hf-compat.js";
  import { languageSummary } from "#lib/languages.js";
  import { llm } from "#lib/llm.svelte.js";
  import { kindLabel, remoteName, type Entry } from "#lib/model-browser.js";
  import { modelNameOf, publisherOf } from "#lib/publisher.js";
  import { speech } from "#lib/speech.svelte.js";
  import { Badge } from "@airlock/ui/components/ui/badge/index.js";

  // Decision (product): a row badge only for state that changes what you do next (loaded, in use,
  // downloading). Compatibility and licence notes live in the detail, so the list stays quiet.
  let { entry, selected, onselect }: { entry: Entry; selected: boolean; onselect: () => void } = $props();

  type Status = { text: string; variant: "success" | "info" | "secondary" | "warning" };
  type Mark = { src?: string | null; brand?: Brand; icon?: Component<{ size?: number }> };
  type Row = { title: string; sub: string; mark: Mark; status?: Status };

  const pct = (done: number, total: number) => `${total > 0 ? Math.round((done / total) * 100) : 0}%`;
  const join = (...parts: (string | number | null | undefined | false)[]) => parts.filter(Boolean).join(" · ");

  const row = $derived.by((): Row => {
    const e = entry;
    if (e.kind === "local") {
      const m = e.model;
      const engine = llm.engine;
      const dl = llm.downloads[m.id];
      const loaded = (engine.state === "ready" || engine.state === "loading") && engine.model === m.id;
      return {
        title: m.name,
        sub: join(formatBytes(m.size_bytes), m.needs_gb && `${m.needs_gb} GB memory`, m.vision && "reads images"),
        mark: m.repo ? { src: explore.avatar(publisherOf(m.repo), false), brand: BRANDS.huggingface } : { icon: IconFileText },
        status: dl
          ? { text: pct(dl.downloaded, dl.total), variant: "info" }
          : loaded
            ? { text: engine.state === "loading" ? "Loading" : "Loaded", variant: engine.state === "loading" ? "info" : "success" }
            : m.recommended && m.file.state !== "downloaded"
              ? { text: "Recommended", variant: "secondary" }
              : undefined,
      };
    }
    if (e.kind === "hf") {
      const m = e.model;
      const dl = explore.download?.repo === m.id ? explore.download : null;
      return {
        title: modelNameOf(m.id),
        sub: join(publisherOf(m.id), formatParams(m.parameters), `${formatCount(m.downloads)} downloads`),
        mark: { src: explore.avatar(publisherOf(m.id), true), brand: BRANDS.huggingface },
        status: dl ? { text: pct(dl.downloaded, dl.total), variant: "info" } : undefined,
      };
    }
    if (e.kind === "speech") {
      const m = e.model;
      const p = speech.progress[m.id];
      return {
        title: m.name,
        sub: join(formatBytes(m.size_mb * 1_048_576), languageSummary(m.supported_languages.length ? m.supported_languages : ["en"])),
        mark: { icon: IconMicrophone2 },
        status: p ? { text: pct(p.downloaded, p.total), variant: "info" } : speech.current === m.id ? { text: "In use", variant: "success" } : undefined,
      };
    }
    const m = e.model;
    const inUse = llm.remote?.ref.connection_id === e.connection.id && llm.remote.ref.model === m.id;
    return {
      title: remoteName(m),
      sub: join(kindLabel[m.kind], m.context_window && `${formatCount(m.context_window)} tokens`),
      mark: { brand: brandFor(e.connection.provider), icon: IconCloud },
      status: inUse ? { text: "In use", variant: "success" } : m.needs_paid ? { text: "Paid", variant: "warning" } : undefined,
    };
  });
</script>

<button
  type="button"
  aria-current={selected ? "true" : undefined}
  data-entry
  onclick={onselect}
  class="flex w-full min-w-0 items-center gap-3 rounded-xl px-2.5 py-2 text-start outline-none transition-colors duration-150 hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring aria-[current=true]:bg-background dark:aria-[current=true]:bg-card"
>
  <BrandMark {...row.mark} />
  <span class="flex min-w-0 flex-1 flex-col gap-0.5">
    <span class="truncate text-sm font-medium">{row.title}</span>
    <span class="truncate text-xs text-muted-foreground tabular-nums">{row.sub}</span>
  </span>
  {#if row.status}<Badge size="sm" variant={row.status.variant} class="shrink-0 tabular-nums">{row.status.text}</Badge>{/if}
</button>
