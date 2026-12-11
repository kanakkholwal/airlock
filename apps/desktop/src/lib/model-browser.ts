import type { Connection, HfModel, ModelInfo, ModelKind, ModelStatus, RemoteModel } from "../bindings";

export type BrowseTab = "local" | "cloud";
export type LocalType = "chat" | "vision" | "dictation";
export type LocalSource = "all" | "picks" | "hf";
export type CloudKind = "all" | ModelKind;

/** One row in the Models list. `key` is stable across refreshes and is what the URL carries. */
export type Entry =
  | { key: string; kind: "local"; model: ModelStatus }
  | { key: string; kind: "hf"; model: HfModel }
  | { key: string; kind: "speech"; model: ModelInfo }
  | { key: string; kind: "remote"; connection: Connection; model: RemoteModel };

export type Section = { id: string; title: string; entries: Entry[] };

const matches = (query: string, ...fields: (string | null | undefined)[]) => {
  const q = query.trim().toLowerCase();
  return !q || fields.some((f) => f?.toLowerCase().includes(q));
};

const nonEmpty = (sections: Section[]) => sections.filter((s) => s.entries.length > 0);

export type LocalInput = {
  type: LocalType;
  source: LocalSource;
  query: string;
  downloadedOnly: boolean;
  models: ModelStatus[];
  speech: ModelInfo[];
  hf: HfModel[];
  /** Hugging Face results only show once the person asked for them. */
  hfShown: boolean;
};

/**
 * Decision (product): what is on disk comes first, then the short Airlock list, then Hugging
 * Face. Dictation models come from the speech engine's own list and never from Hugging Face.
 */
export function localSections(i: LocalInput): Section[] {
  if (i.type === "dictation") {
    const found = i.speech.filter((m) => matches(i.query, m.name, m.description));
    const on = found.filter((m) => m.is_downloaded);
    const off = found.filter((m) => !m.is_downloaded);
    const speech = (list: ModelInfo[]): Entry[] => list.map((m) => ({ key: `speech:${m.id}`, kind: "speech", model: m }));
    return nonEmpty([
      { id: "downloaded", title: "Downloaded", entries: speech(on) },
      ...(i.downloadedOnly
        ? []
        : [
            { id: "recommended", title: "Recommended", entries: speech(off.filter((m) => m.is_recommended)) },
            { id: "more", title: "More models", entries: speech(off.filter((m) => !m.is_recommended).sort((a, b) => a.size_mb - b.size_mb)) },
          ]),
    ]);
  }
  const vision = i.type === "vision";
  const found = i.models.filter(
    (m) => m.kind === "chat" && (!vision || m.vision) && matches(i.query, m.name, m.description, m.repo),
  );
  const local = (list: ModelStatus[]): Entry[] => list.map((m) => ({ key: `local:${m.id}`, kind: "local", model: m }));
  const on = found.filter((m) => m.file.state === "downloaded");
  const picks = found
    .filter((m) => m.file.state !== "downloaded" && !m.imported)
    .sort((a, b) => Number(b.recommended) - Number(a.recommended));
  const hf: Entry[] = i.hf.filter((m) => !vision || m.vision).map((m) => ({ key: `hf:${m.id}`, kind: "hf", model: m }));
  if (i.downloadedOnly) return nonEmpty([{ id: "downloaded", title: "Downloaded", entries: local(on) }]);
  if (i.source === "hf") return nonEmpty([{ id: "hf", title: "Hugging Face", entries: hf }]);
  return nonEmpty([
    { id: "downloaded", title: "Downloaded", entries: local(on) },
    { id: "picks", title: "Airlock picks", entries: local(picks) },
    ...(i.source === "all" && i.hfShown ? [{ id: "hf", title: "Hugging Face", entries: hf }] : []),
  ]);
}

export type CloudInput = {
  kind: CloudKind;
  account: string;
  query: string;
  connections: Connection[];
  models: Record<string, RemoteModel[] | undefined>;
};

/** The name a remote model shows: the last part of `@cf/meta/llama-3.1-8b`. */
export const remoteName = (m: RemoteModel) => m.id.split("/").pop() ?? m.id;

/**
 * Decision (product): Cloud only lists what linked accounts offer, one section per account.
 * Signing in and managing accounts live in Settings, Connections, so this page stays a picker.
 */
export function cloudSections(i: CloudInput): Section[] {
  return nonEmpty(
    i.connections
      .filter((c) => i.account === "all" || c.id === i.account)
      .map((c) => ({
        id: c.id,
        title: c.provider,
        entries: (i.models[c.id] ?? [])
          .filter((m) => (i.kind === "all" || m.kind === i.kind) && matches(i.query, m.id, m.description))
          .map((m): Entry => ({ key: `remote:${c.id}:${m.id}`, kind: "remote", connection: c, model: m })),
      })),
  );
}

export const kindLabel: Record<ModelKind, string> = {
  chat: "Chat",
  vision: "Reads images",
  speech: "Text to speech",
  transcription: "Speech to text",
  image: "Makes images",
  embedding: "Search by meaning",
  translation: "Translation",
  other: "Not used by Airlock yet",
};

/** Kinds present across the loaded accounts, in a fixed order, so the list never jumps around. */
const KIND_ORDER: ModelKind[] = ["chat", "vision", "transcription", "speech", "image", "translation", "embedding", "other"];
export function cloudKinds(models: Record<string, RemoteModel[] | undefined>): ModelKind[] {
  const seen = new Set(Object.values(models).flatMap((list) => (list ?? []).map((m) => m.kind)));
  return KIND_ORDER.filter((k) => seen.has(k));
}
