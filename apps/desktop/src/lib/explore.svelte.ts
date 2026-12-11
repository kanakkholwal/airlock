import { Channel } from "@tauri-apps/api/core";
import {
  commands,
  type DownloadEvent,
  type HfFile,
  type HfModel,
  type HfRepo,
  type SystemMemory,
} from "../bindings";
import { inTauri } from "./env";
import { llm } from "./llm.svelte";

export type ExploreTask = "chat" | "vision";
export type ExploreSort = "trendingScore" | "downloads" | "likes" | "lastModified";

export type Readme = { state: "loading" } | { state: "ok"; text: string } | { state: "error"; message: string };

export type RepoDownload = {
  repo: string;
  phase: "downloading" | "verifying";
  downloaded: number;
  total: number;
  bytesPerSecond: number;
};

/** Browses Hugging Face for GGUF models the local engine can run, and downloads a chosen file. */
class ExploreStore {
  query = $state("");
  task = $state<ExploreTask>("chat");
  sort = $state<ExploreSort>("trendingScore");
  results = $state<HfModel[]>([]);
  searching = $state(false);
  error = $state<string | null>(null);

  /** The repo open in the detail pane, with its files once they load. */
  selected = $state<HfRepo | null>(null);
  loadingRepo = $state(false);
  repoError = $state<string | null>(null);
  memory = $state<SystemMemory | null>(null);
  download = $state<RepoDownload | null>(null);
  downloadError = $state<string | null>(null);

  private timer: ReturnType<typeof setTimeout> | undefined;
  private runId = 0;

  /** Search after a short pause in typing, so each keystroke is not a network call. */
  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.search(), 400);
  }

  async search() {
    if (!inTauri()) return;
    const id = ++this.runId;
    this.searching = true;
    this.error = null;
    const res = await commands.llmHfSearch(this.query.trim(), this.task, this.sort);
    if (id !== this.runId) return; // a newer search replaced this one
    this.searching = false;
    if (res.status === "ok") this.results = res.data;
    else {
      this.results = [];
      this.error = res.error;
    }
  }

  /** Publisher avatars as data URLs; null once known to have none (or not cached, offline). */
  avatars = $state<Record<string, string | null>>({});
  private asked = new Set<string>();

  /**
   * Decision (privacy): `fetch` only for publishers of Hugging Face results, which the person
   * already searched for. Airlock's own list reads the disk cache and never contacts the site.
   */
  avatar(name: string, fetch: boolean): string | null | undefined {
    const key = `${name}:${fetch}`;
    if (inTauri() && name && !this.asked.has(key) && !this.avatars[name]) {
      this.asked.add(key);
      void commands.llmHfAvatar(name, fetch).then((res) => {
        if (res.status === "ok" && (res.data || this.avatars[name] === undefined)) this.avatars[name] = res.data;
      });
    }
    return this.avatars[name];
  }

  /** Model card text per repo, so switching between models does not refetch it. */
  readmes = $state<Record<string, Readme>>({});

  /** Fetches a repo's model card once; a failed fetch is retried on the next call. */
  async loadReadme(repo: string) {
    const known = this.readmes[repo];
    if (known && known.state !== "error") return;
    this.readmes[repo] = { state: "loading" };
    const res = await commands.llmHfReadme(repo);
    this.readmes[repo] = res.status === "ok" ? { state: "ok", text: res.data } : { state: "error", message: res.error };
  }

  async open(model: HfModel) {
    if (this.selected?.model.id === model.id && !this.repoError) return;
    this.selected = { model, files: [] };
    this.loadingRepo = true;
    this.repoError = null;
    this.downloadError = null;
    const [repo, mem] = await Promise.all([commands.llmHfFiles(model.id), commands.llmSystemMemory()]);
    if (this.selected?.model.id !== model.id) return; // another model was opened meanwhile
    this.loadingRepo = false;
    this.memory = mem;
    if (repo.status === "ok") this.selected = repo.data;
    else this.repoError = repo.error;
  }

  /** Downloads `file` (and its vision projector, if any); resolves true once the model is added. */
  async fetch(repo: string, file: HfFile, projector: HfFile | null): Promise<boolean> {
    this.downloadError = null;
    const total = file.size_bytes + (projector?.size_bytes ?? 0);
    this.download = { repo, phase: "downloading", downloaded: 0, total, bytesPerSecond: 0 };
    let cancelled = false;
    const channel = new Channel<DownloadEvent>();
    channel.onmessage = (e) => {
      if (e.type === "progress") {
        this.download = {
          repo,
          phase: "downloading",
          downloaded: e.downloaded,
          total: e.total,
          bytesPerSecond: e.bytes_per_second,
        };
      } else if (e.type === "verifying" && this.download) {
        this.download = { ...this.download, phase: "verifying" };
      } else if (e.type === "cancelled") {
        cancelled = true;
      } else if (e.type === "error") {
        this.downloadError = e.message;
      }
    };
    const res = await commands.llmHfDownload(repo, file.name, projector?.name ?? null, channel);
    this.download = null;
    if (res.status === "error") this.downloadError = res.error;
    if (this.downloadError || cancelled) return false;
    await llm.refresh();
    return true;
  }

  cancel(repo: string, file: HfFile) {
    return commands.llmDownloadCancel(`hf:${repo}/${file.name}`);
  }
}

export const explore = new ExploreStore();
