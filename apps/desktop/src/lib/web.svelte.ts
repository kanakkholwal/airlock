import { commands, type WebSettings, type WebStatus } from "../bindings";
import { inTauri } from "./env";

/** Which web providers the assistant searches and reads with, and their keys. */
class WebStore {
  /** Who "Automatic" searches with: Firecrawl's cloud when it has a key, else the first other
   * search tool with one. Mirrors `auto_search` in web.rs. */
  get autoSearch() {
    const usable = (this.status?.providers ?? []).filter((p) => !p.local && p.can_search && (p.keyless || p.has_key));
    return usable.find((p) => p.id === "firecrawl") ?? usable[0] ?? null;
  }

  status = $state<WebStatus | null>(null);
  error = $state<string | null>(null);

  async load() {
    if (!inTauri()) return;
    const res = await commands.webStatus();
    if (res.status === "ok") {
      this.status = res.data;
      this.error = null;
    } else this.error = res.error;
  }

  async choose(next: Partial<WebSettings>) {
    if (!this.status) return;
    const res = await commands.webSetSettings({ ...this.status.settings, ...next });
    if (res.status === "error") this.error = res.error;
    await this.load();
  }

  /** Which provider is signing in right now, so its row can show it is waiting on the browser. */
  signingIn = $state<string | null>(null);

  async signIn(id: string) {
    this.signingIn = id;
    this.error = null;
    try {
      const res = await commands.webSignIn(id);
      if (res.status === "error") this.error = res.error;
    } finally {
      this.signingIn = null;
    }
    await this.load();
  }

  /** An empty key removes the saved one. */
  async setKey(id: string, key: string) {
    const res = await commands.webSetKey(id, key.trim() || null);
    if (res.status === "error") this.error = res.error;
    await this.load();
  }
}

export const web = new WebStore();
