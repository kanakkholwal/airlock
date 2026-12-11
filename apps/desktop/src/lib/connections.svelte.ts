import { commands, type Connection, type ProviderDef, type RemoteModel } from "../bindings";
import { inTauri } from "./env";

/** The person's linked accounts (Cloudflare first). Keys stay in Rust and the OS key store. */
class ConnectionsStore {
  providers = $state<ProviderDef[]>([]);
  list = $state<Connection[]>([]);
  models = $state<Record<string, RemoteModel[]>>({});
  loaded = $state(false);
  /** The id being worked on, or "new" while a connection is being added. */
  busy = $state<string | null>(null);
  error = $state<string | null>(null);

  /**
   * Models learned to reject chat messages (see `rejectsChat`). Decision (code): a hint the app
   * learns, not user data, so it lives in localStorage and Rust's model list stays as Cloudflare says.
   */
  notChat = $state<string[]>(
    typeof localStorage !== "undefined" ? JSON.parse(localStorage.getItem("airlock-not-chat") ?? "[]") : [],
  );

  markNotChat(model: string) {
    if (this.notChat.includes(model)) return;
    this.notChat = [...this.notChat, model];
    localStorage.setItem("airlock-not-chat", JSON.stringify(this.notChat));
  }

  /** A model chat can use: filed as chat or vision, and not learned to reject chat messages. */
  canChat(m: RemoteModel) {
    return (m.kind === "chat" || m.kind === "vision") && !this.notChat.includes(m.id);
  }

  /** The model lists with learned non-chat models moved out of chat, for pickers and filters. */
  get modelsForPickers(): Record<string, RemoteModel[]> {
    return Object.fromEntries(
      Object.entries(this.models).map(([id, list]) => [id, list.map((m) => (this.notChat.includes(m.id) ? { ...m, kind: "other" as const } : m))]),
    );
  }

  provider(id: string) {
    return this.providers.find((p) => p.id === id);
  }

  /**
   * Decision (product): one account per provider, shown by the provider's name. The account's own
   * label (often "<email>'s Account") is personal data the person does not need to read back.
   */
  name(c: Connection) {
    return this.provider(c.provider)?.name ?? c.provider;
  }

  async load() {
    if (!inTauri()) return;
    this.providers = await commands.connectionProviders();
    const res = await commands.connectionList();
    if (res.status === "ok") this.list = res.data;
    else this.error = res.error;
    this.loaded = true;
  }

  /** Runs a call with one busy marker and one error channel. `undefined` means it failed. */
  private async run<T>(key: string, call: () => Promise<{ status: "ok"; data: T } | { status: "error"; error: string }>) {
    this.busy = key;
    this.error = null;
    try {
      const res = await call();
      if (res.status === "ok") return { data: res.data };
      this.error = res.error;
      return undefined;
    } finally {
      this.busy = null;
    }
  }

  private put(connection: Connection) {
    const at = this.list.findIndex((c) => c.id === connection.id);
    this.list = at === -1 ? [...this.list, connection] : this.list.with(at, connection);
  }

  /** Browser sign-in, offered only when the provider has a registered client. */
  canSignIn(providerId: string) {
    return Boolean(this.provider(providerId)?.oauth?.client_id);
  }

  async signIn(providerId: string) {
    const added = await this.run("new", () => commands.connectionSignIn(providerId));
    if (added) this.put(added.data);
  }

  async addCloudflare(token: string, accountId: string) {
    const added = await this.run("new", () => commands.connectionAddCloudflare(token, accountId.trim() || null));
    if (added) this.put(added.data);
    return added !== undefined;
  }

  async probe(id: string) {
    const checked = await this.run(id, () => commands.connectionProbe(id));
    if (checked) this.put(checked.data);
  }

  async remove(id: string) {
    const done = await this.run(id, () => commands.connectionRemove(id));
    if (done) {
      this.list = this.list.filter((c) => c.id !== id);
      const { [id]: _, ...rest } = this.models;
      this.models = rest;
    }
  }

  async loadModels(id: string) {
    const models = await this.run(id, () => commands.connectionModels(id));
    if (models) this.models = { ...this.models, [id]: models.data };
  }
}

export const connections = new ConnectionsStore();
