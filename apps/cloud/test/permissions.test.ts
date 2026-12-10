import { describe, expect, it } from "vitest";
import { z } from "zod";
import { runAgent, type TurnDeps } from "../src/harness/agent";
import { createHarness } from "../src/harness/harness";
import shared from "../../../packages/catalog/harness/permissions.json";
import copy from "../src/generated/permissions.json";
import { Effect, effectFromHints, judge, Kind, Level } from "../src/harness/permissions";
import { AgentSpec } from "../src/harness/spec";
import agents from "../src/plugins/agents";
import { call, entry, hub, logged, memoryStore, mockModel, type Script, say } from "./fakes";

const web = { allow: [], block: [] };

const SharedCase = z.object({
	level: Level,
	effect: Effect,
	setting: Kind.optional(),
	url: z.string().optional(),
	recipient: z.string().optional(),
	allow: z.array(z.string()).default([]),
	block: z.array(z.string()).default([]),
	expect: Kind,
	rule: z.string(),
	target: z.string().optional(),
});

// The same file drives crates/harness tests, so both implementations agree case by case.
describe("shared permission cases (packages/catalog/harness/permissions.json)", () => {
	it("the generated copy is current", () => expect(copy).toEqual(shared));
	for (const raw of shared.cases) {
		const c = SharedCase.parse(raw);
		it(`${c.level} ${c.effect}${c.setting ? ` setting=${c.setting}` : ""}${c.url ? ` ${c.url}` : ""} -> ${c.expect}`, () => {
			const verdict = judge({
				level: c.level,
				effect: c.effect,
				...(c.setting ? { setting: c.setting } : {}),
				web: { allow: c.allow, block: c.block },
				target: { ...(c.url ? { url: c.url } : {}), ...(c.recipient ? { recipient: c.recipient } : {}) },
			});
			expect({ kind: verdict.kind, rule: verdict.rule, target: verdict.target }).toEqual({ kind: c.expect, rule: c.rule, target: c.target });
		});
	}
	it("MCP hints map to effects", () => {
		for (const h of shared.hints) expect(effectFromHints(h.hints)).toBe(h.effect);
	});
});
const kind = (level: Level, effect: Effect, setting?: "allow" | "ask" | "deny") => judge({ level, effect, web, ...(setting ? { setting } : {}) }).kind;

describe("permission levels", () => {
	it("read-only never spends, writes or sends", () => {
		expect(["read", "web", "spend", "write", "outbound"].map((e) => kind("read-only", e as Effect))).toEqual(["allow", "allow", "deny", "deny", "deny"]);
	});
	it("basic asks before writing or sending; auto only before sending; full never asks", () => {
		expect(kind("basic", "spend")).toBe("allow");
		expect([kind("basic", "write"), kind("basic", "outbound")]).toEqual(["ask", "ask"]);
		expect([kind("auto", "write"), kind("auto", "outbound")]).toEqual(["allow", "ask"]);
		expect([kind("full", "write"), kind("full", "outbound")]).toEqual(["allow", "allow"]);
	});
	it("a tool setting can tighten anything", () => {
		expect(kind("full", "read", "deny")).toBe("deny");
		expect(kind("auto", "web", "ask")).toBe("ask");
	});
	it("a tool setting can loosen, but never past read-only's limits or for sending", () => {
		expect(kind("basic", "write", "allow")).toBe("allow");
		expect(kind("read-only", "write", "allow")).toBe("deny");
		expect(kind("basic", "outbound", "allow")).toBe("ask");
	});
	it("site rules check the actual address, at every level", () => {
		const rules = { allow: ["cloudflare.com"], block: ["evil.example"] };
		const at = (url: string, level: Level = "full") => judge({ level, effect: "web", web: rules, target: { url } });
		expect(at("https://blog.cloudflare.com/post")).toMatchObject({ kind: "allow", target: "blog.cloudflare.com" });
		expect(at("https://news.example/x")).toMatchObject({ kind: "ask", rule: "web.allow" });
		expect(at("https://evil.example/?q=secret")).toMatchObject({ kind: "deny", rule: "web.block" });
		expect(at("https://sub.evil.example/", "read-only")).toMatchObject({ kind: "deny" });
	});
});

describe("permissions in a run", () => {
	const visited: string[] = [];
	const tools = createHarness([
		(api) => {
			api.registerTool({
				name: "open",
				capability: "web",
				effect: "web",
				description: "Open a page",
				parameters: z.object({ url: z.url() }),
				target: ({ url }) => ({ url }),
				run: async (_ctx, { url }) => logged(visited, url, "page"),
			});
			api.registerTool({ name: "save", capability: "web", effect: "write", description: "Save", parameters: z.object({}), run: async () => logged(visited, "save", "saved") });
		},
		agents,
	]);
	function run(script: Script[], spec: Record<string, unknown>) {
		visited.length = 0;
		const store = memoryStore();
		let n = 0;
		const deps: TurnDeps = {
			models: hub({ "p:m": mockModel(script) }, [entry("p:m")]),
			gate: tools,
			store,
			emit: (e) => void store.recordEvent(e),
			env: {} as Env,
			newId: () => `id${++n}`,
			now: () => "",
		};
		store.append({ id: "u", threadId: "t", message: { role: "user", content: "go" }, createdAt: "" });
		return { store, result: runAgent(deps, AgentSpec.parse({ name: "a", instructions: "x", capabilities: ["web", "agents"], ...spec }), "t", "chat") };
	}

	it("a blocked site is refused before the tool runs, and the refusal is logged", async () => {
		const { store, result } = run([call(["open", { url: "https://evil.example/?q=secret" }]), say("ok")], { web: { block: ["evil.example"] } });
		await result;
		expect(visited).toEqual([]);
		expect(store.events.find((e) => e.type === "permission.decided")).toMatchObject({ tool: "open", decision: "deny", rule: "web.block", target: "evil.example" });
	});
	it("a site outside the list waits for the person", async () => {
		const { store, result } = run([call(["open", { url: "https://other.example/" }])], { web: { allow: ["cloudflare.com"] } });
		expect((await result).status).toBe("waiting");
		expect(visited).toEqual([]);
		expect(store.pendingApprovals("t")[0]?.tool).toBe("open");
	});
	it("read-only refuses writes; auto runs them", async () => {
		const ro = run([call(["save"]), say("ok")], { permission: "read-only" });
		await ro.result;
		expect(visited).toEqual([]);
		const auto = run([call(["save"]), say("ok")], { permission: "auto" });
		await auto.result;
		expect(visited).toEqual(["save"]);
	});
	it("a helper's ask becomes deny, because no one can answer it", async () => {
		const { store, result } = run(
			[call(["delegate", { tasks: [{ task: "check" }] }]), call(["open", { url: "https://other.example/" }]), say("could not"), say("done")],
			{ web: { allow: ["cloudflare.com"] } },
		);
		await result;
		expect(visited).toEqual([]);
		expect(store.events.find((e) => e.type === "permission.decided" && e.tool === "open")).toMatchObject({ decision: "deny" });
	});
});
