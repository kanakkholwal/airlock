import { describe, expect, it } from "vitest";
import type { Connection, HfModel, ModelInfo, ModelStatus, RemoteModel } from "../bindings";
import { cloudKinds, cloudSections, localSections, type LocalInput } from "./model-browser";

const model = (id: string, over: Partial<ModelStatus> = {}) =>
  ({ id, name: id, description: "", kind: "chat", vision: false, imported: false, recommended: false, repo: null, file: { state: "not_downloaded" }, ...over }) as ModelStatus;
const hf = (id: string, vision = false) => ({ id, vision }) as HfModel;
const speech = (id: string, over: Partial<ModelInfo> = {}) =>
  ({ id, name: id, description: "", is_downloaded: false, is_recommended: false, size_mb: 100, ...over }) as ModelInfo;

const base: LocalInput = { type: "chat", source: "all", query: "", downloadedOnly: false, models: [], speech: [], hf: [], hfShown: false };
const ids = (s: ReturnType<typeof localSections>) => s.map((x) => [x.id, x.entries.map((e) => e.key)]);

describe("localSections", () => {
  const models = [
    model("a", { file: { state: "downloaded" } }),
    model("b", { recommended: true }),
    model("c"),
    model("v", { vision: true }),
    model("tts", { kind: "speech" }),
  ];

  it("puts downloaded first, then picks with recommended on top, and skips speech kinds", () => {
    expect(ids(localSections({ ...base, models }))).toEqual([
      ["downloaded", ["local:a"]],
      ["picks", ["local:b", "local:c", "local:v"]],
    ]);
  });

  it("shows Hugging Face only once asked for, and alone when it is the source", () => {
    const withHf = { ...base, models, hf: [hf("x/y")] };
    expect(ids(localSections(withHf)).map(([id]) => id)).not.toContain("hf");
    expect(ids(localSections({ ...withHf, hfShown: true })).at(-1)).toEqual(["hf", ["hf:x/y"]]);
    expect(ids(localSections({ ...withHf, source: "hf" }))).toEqual([["hf", ["hf:x/y"]]]);
  });

  it("filters by vision, query and downloaded", () => {
    expect(ids(localSections({ ...base, models, type: "vision" }))).toEqual([["picks", ["local:v"]]]);
    expect(ids(localSections({ ...base, models, query: "B" }))).toEqual([["picks", ["local:b"]]]);
    expect(ids(localSections({ ...base, models, downloadedOnly: true }))).toEqual([["downloaded", ["local:a"]]]);
  });

  it("lists dictation models from the speech engine, smallest of the rest first", () => {
    const list = [speech("on", { is_downloaded: true }), speech("rec", { is_recommended: true }), speech("big", { size_mb: 900 }), speech("small", { size_mb: 50 })];
    expect(ids(localSections({ ...base, type: "dictation", speech: list, hf: [hf("x/y")], hfShown: true }))).toEqual([
      ["downloaded", ["speech:on"]],
      ["recommended", ["speech:rec"]],
      ["more", ["speech:small", "speech:big"]],
    ]);
  });
});

describe("cloudSections", () => {
  const cf = { id: "c1", provider: "cloudflare", label: "Work" } as Connection;
  const home = { id: "c2", provider: "cloudflare", label: "Home" } as Connection;
  const remote = (id: string, kind: RemoteModel["kind"]) => ({ id, kind, description: "" }) as RemoteModel;
  const models = { c1: [remote("@cf/a/chat-1", "chat"), remote("@cf/b/whisper", "transcription")], c2: [remote("@cf/c/chat-2", "chat")] };
  const keys = (s: ReturnType<typeof cloudSections>) => s.map((x) => [x.id, x.entries.map((e) => e.key)]);

  it("gives each linked account its own section", () => {
    expect(keys(cloudSections({ kind: "all", account: "all", query: "", connections: [cf, home], models }))).toEqual([
      ["c1", ["remote:c1:@cf/a/chat-1", "remote:c1:@cf/b/whisper"]],
      ["c2", ["remote:c2:@cf/c/chat-2"]],
    ]);
  });

  it("filters by kind, query and account, and is empty with nothing linked", () => {
    expect(keys(cloudSections({ kind: "transcription", account: "all", query: "whis", connections: [cf, home], models }))).toEqual([
      ["c1", ["remote:c1:@cf/b/whisper"]],
    ]);
    expect(keys(cloudSections({ kind: "chat", account: "c2", query: "", connections: [cf, home], models }))).toEqual([["c2", ["remote:c2:@cf/c/chat-2"]]]);
    expect(cloudSections({ kind: "chat", account: "all", query: "", connections: [], models: {} })).toEqual([]);
  });

  it("orders kinds the same way whatever the account returns", () => {
    expect(cloudKinds({ c1: [remote("x", "image"), remote("y", "chat")], c2: undefined })).toEqual(["chat", "image"]);
  });
});
