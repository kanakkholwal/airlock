import sharedWeb from "../../../packages/catalog/harness/web-providers.json";
import { describe, expect, it } from "vitest";
import { checkUrl, orderFor, webFor } from "../src/adapters/web";
import { htmlToText, WEB_PROVIDERS } from "../src/adapters/web/providers";
import { cronIssue } from "../src/harness/schedule";
import { AgentSpec } from "../src/harness/spec";

type Seen = { url: string; init?: RequestInit };

/** A fake network: answers by URL prefix and records every request. */
function net(routes: Record<string, (req: Seen) => Response>) {
	const seen: Seen[] = [];
	const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		seen.push({ url, init });
		const hit = Object.entries(routes).find(([prefix]) => url.startsWith(prefix));
		if (!hit) return new Response("not found", { status: 404 });
		return hit[1]({ url, init });
	}) as typeof fetch;
	return { f, seen };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const html = (body: string) => new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });
const LONG = "Real article text. ".repeat(30);
const aiWith = (data: string | null) =>
	({
		toMarkdown: async () => (data === null ? { id: "1", name: "p", mimeType: "text/html", format: "error", error: "x" } : { id: "1", name: "p", mimeType: "text/html", format: "markdown", tokens: 1, data }),
		websearch: async () => json({ items: [{ url: "https://cf.example/a", title: "CF result", description: "from cloudflare" }] }),
	}) as unknown as Ai;
const body = (s: Seen) => JSON.parse(String(s.init?.body));
const header = (s: Seen, name: string) => new Headers(s.init?.headers).get(name);

describe("schedules", () => {
	it("accepts daily and quarter-hourly crons", () => {
		expect(cronIssue("0 7 * * *")).toBeNull();
		expect(cronIssue("*/15 * * * *")).toBeNull();
		expect(cronIssue("0,30 9-17 * * MON-FRI")).toBeNull();
	});
	it("refuses anything that fires more than every 15 minutes, or is not cron", () => {
		for (const bad of ["* * * * *", "*/5 * * * *", "0-10 * * * *", "0,5,10,15,20 * * * *"]) expect(cronIssue(bad)).toContain("15 minutes");
		expect(cronIssue("every morning")).toContain("five cron fields");
	});
	it("a spec with a bad schedule is rejected where every spec is parsed", () => {
		expect(AgentSpec.safeParse({ name: "a", instructions: "x", capabilities: [], schedule: "* * * * *" }).success).toBe(false);
		expect(AgentSpec.safeParse({ name: "a", instructions: "x", capabilities: [], schedule: "0 7 * * *" }).success).toBe(true);
	});
});

describe("provider order", () => {
	const ids = (env: Partial<Env>, cap: "search" | "read") => orderFor({ env, fetch }, cap).map((p) => p.id);

	it("defaults to built-ins: fetch then browser to read, Cloudflare to search", () => {
		const env = { AI: aiWith(""), BROWSER: {} as BrowserRun };
		expect(ids(env, "read")).toEqual(["fetch", "browser"]);
		expect(ids(env, "search")).toEqual(["cloudflare", "context-dev"]);
	});
	it("a key puts that provider first for search and after the built-ins for reading", () => {
		const env = { AI: aiWith(""), BRAVE_API_KEY: "b", FIRECRAWL_API_KEY: "f" };
		expect(ids(env, "search")).toEqual(["brave", "firecrawl", "cloudflare", "context-dev"]);
		expect(ids(env, "read")).toEqual(["fetch", "firecrawl"]);
	});
	it("an explicit order wins, keeps keyless providers, and drops ones not set up", () => {
		const env = { WEB_SEARCH_ORDER: "context-dev, brave, serpapi", WEB_READ_ORDER: "jina,fetch" };
		expect(ids(env, "search")).toEqual(["context-dev"]);
		expect(ids(env, "read")).toEqual(["jina", "fetch"]);
	});
	it("lists the store with what is set up", () => {
		const list = webFor({ BRAVE_API_KEY: "b" }).providers();
		expect(list.find((p) => p.id === "brave")).toMatchObject({ ready: true, can: ["search"], key: "BRAVE_API_KEY" });
		expect(list.find((p) => p.id === "tavily")).toMatchObject({ ready: false, can: ["search", "read"] });
	});
});

describe("URL guard", () => {
	it("refuses private, local and non-web addresses", () => {
		for (const bad of ["http://localhost/x", "http://127.0.0.1", "http://10.1.2.3", "http://192.168.1.1", "http://172.20.0.1", "http://[::1]/", "http://printer.local", "file:///etc/passwd", "nope"]) {
			expect(() => checkUrl(bad), bad).toThrow();
		}
		expect(checkUrl("https://example.com/a").hostname).toBe("example.com");
	});
});

describe("reading pages", () => {
	it("fetches and converts with Workers AI by default", async () => {
		const { f } = net({ "https://news.example": () => html(`<title> Big news </title><p>${LONG}</p>`) });
		const out = await webFor({ AI: aiWith(`# Big news\n\n${LONG}`) }, f).read("https://news.example/story");
		expect(out.provider).toBe("fetch");
		expect(out.page).toMatchObject({ title: "Big news" });
		expect(out.page.markdown.startsWith("# Big news")).toBe(true);
	});
	it("falls back to plain text when conversion is unavailable", async () => {
		const { f } = net({ "https://a.example": () => html(`<script>bad()</script><h2>Title</h2><p>${LONG}</p>`) });
		const out = await webFor({ AI: aiWith(null) }, f).read("https://a.example");
		expect(out.page.markdown).toContain("## Title");
		expect(out.page.markdown).not.toContain("bad()");
	});
	it("hands a near-empty (JavaScript) page to Browser Run", async () => {
		const { f } = net({ "https://app.example": () => html("<div id=root></div>") });
		const BROWSER = { quickAction: async () => json({ success: true, result: "# Rendered app", meta: {} }) } as unknown as BrowserRun;
		const out = await webFor({ AI: aiWith(""), BROWSER }, f).read("https://app.example");
		expect(out).toMatchObject({ provider: "browser", page: { markdown: "# Rendered app" } });
	});
	it("says which providers failed and why when none can read", async () => {
		const { f } = net({ "https://down.example": () => new Response("x", { status: 503 }) });
		await expect(webFor({}, f).read("https://down.example")).rejects.toThrow(/fetch: HTTP 503/);
	});
	it("maps third-party readers", async () => {
		const { f, seen } = net({
			"https://api.firecrawl.dev/v2/scrape": () => json({ data: { markdown: "# FC", metadata: { title: "T" } } }),
			"https://api.tavily.com/extract": () => json({ results: [], failed_results: [{ url: "u", error: "blocked" }] }),
			"https://r.jina.ai/": () => new Response("# Jina"),
		});
		const env = { WEB_READ_ORDER: "tavily,firecrawl", TAVILY_API_KEY: "t", FIRECRAWL_API_KEY: "f" };
		const out = await webFor(env, f).read("https://x.example/p");
		expect(out).toMatchObject({ provider: "firecrawl", page: { title: "T", markdown: "# FC" } });
		expect(body(seen[1] as Seen)).toEqual({ url: "https://x.example/p", formats: [{ type: "markdown" }] });
		expect((await webFor({ WEB_READ_ORDER: "jina" }, f).read("https://x.example/p")).page.markdown).toBe("# Jina");
	});
});

describe("searching", () => {
	it("uses Cloudflare Web Search with no keys", async () => {
		const out = await webFor({ AI: aiWith("") }).search("cats", 3);
		expect(out).toMatchObject({ provider: "cloudflare", results: [{ title: "CF result", url: "https://cf.example/a", snippet: "from cloudflare" }] });
	});
	it("maps Brave", async () => {
		const { f, seen } = net({ "https://api.search.brave.com/": () => json({ web: { results: [{ title: "B", url: "https://b", description: "d", page_age: "2026-12-01" }] } }) });
		const out = await webFor({ BRAVE_API_KEY: "key" }, f).search("q x", 2);
		expect(out.results).toEqual([{ title: "B", url: "https://b", snippet: "d", published: "2026-12-01" }]);
		expect(seen[0]?.url).toContain("q=q%20x&count=2");
		expect(header(seen[0] as Seen, "x-subscription-token")).toBe("key");
	});
	it("maps SerpAPI, Tavily, Exa, Firecrawl and context.dev", async () => {
		const { f, seen } = net({
			"https://serpapi.com/search": () => json({ organic_results: [{ title: "S", link: "https://s", snippet: "s" }] }),
			"https://api.tavily.com/search": () => json({ results: [{ title: "T", url: "https://t", content: "t", published_date: null }] }),
			"https://api.exa.ai/search": () => json({ results: [{ title: "E", url: "https://e", highlights: ["first", "second"], text: "e".repeat(500), publishedDate: "2026-01-01" }] }),
			"https://api.firecrawl.dev/v2/search": () => json({ data: { web: [{ title: "F", url: "https://f", description: "f" }] } }),
			"https://api.context.dev/v1/web/search": () => json({ results: [{ url: "https://c", description: "c" }] }),
		});
		const one = async (id: string, env: Partial<Env>) => (await webFor({ ...env, WEB_SEARCH_ORDER: id }, f).search("q", 1)).results[0];
		expect(await one("serpapi", { SERPAPI_API_KEY: "k" })).toEqual({ title: "S", url: "https://s", snippet: "s" });
		expect(await one("tavily", { TAVILY_API_KEY: "k" })).toEqual({ title: "T", url: "https://t", snippet: "t" });
		expect((await one("exa", { EXA_API_KEY: "k" }))?.snippet).toBe("first ... second");
		expect(body(seen.find((s) => s.url.includes("exa.ai")) as Seen).contents).toEqual({ highlights: { maxCharacters: 400 } });
		expect(await one("firecrawl", { FIRECRAWL_API_KEY: "k" })).toEqual({ title: "F", url: "https://f", snippet: "f" });
		expect(await one("context-dev", {})).toEqual({ title: "https://c", url: "https://c", snippet: "c" });
		expect(header(seen.find((s) => s.url.includes("context.dev")) as Seen, "authorization")).toBeNull();
		expect(header(seen.find((s) => s.url.includes("tavily")) as Seen, "authorization")).toBe("Bearer k");
	});
	it("moves on when a provider returns nothing", async () => {
		const { f } = net({ "https://api.search.brave.com/": () => json({ web: { results: [] } }) });
		const out = await webFor({ BRAVE_API_KEY: "k", AI: aiWith("") }, f).search("q");
		expect(out.provider).toBe("cloudflare");
	});
});

describe("default fetch", () => {
	it("calls the global fetch unbound, as Workers requires", async () => {
		const real = globalThis.fetch;
		let self: unknown = "unset";
		globalThis.fetch = function (this: unknown) {
			self = this;
			return Promise.resolve(json({ results: [{ url: "https://c", description: "c" }] }));
		} as typeof fetch;
		try {
			await webFor({ WEB_SEARCH_ORDER: "context-dev" }).search("q", 1);
		} finally {
			globalThis.fetch = real;
		}
		expect(self === undefined || self === globalThis).toBe(true);
	});
});

describe("htmlToText", () => {
	it("keeps headings, lists and entities, drops scripts and styles", () => {
		expect(htmlToText("<style>x{}</style><h1>A &amp; B</h1><ul><li>one</li></ul>")).toBe("# A & B\n\n- one");
	});
});

describe("listing site pages", () => {
	const xml = (body: string) => new Response(body, { headers: { "content-type": "application/xml" } });
	const urlset = (...entries: [string, string?][]) =>
		`<?xml version="1.0"?><urlset>${entries.map(([u, d]) => `<url><loc>${u}</loc>${d ? `<lastmod>${d}</lastmod>` : ""}</url>`).join("")}</urlset>`;

	it("reads the sitemap, newest first, and narrows by topic", async () => {
		const { f } = net({
			"https://blog.example/robots.txt": () => new Response("nope", { status: 404 }),
			"https://blog.example/sitemap.xml": () =>
				xml(urlset(["https://blog.example/old-ai", "2025-01-01"], ["https://blog.example/new-ai", "2026-12-01"], ["https://blog.example/about"])),
		});
		const out = await webFor({}, f).map("https://blog.example/", { search: "ai" });
		expect(out.provider).toBe("sitemap");
		expect(out.pages.map((p) => p.url)).toEqual(["https://blog.example/new-ai", "https://blog.example/old-ai"]);
		expect(out.pages[0]?.updated).toBe("2026-12-01");
	});
	it("counts a page in several languages once, keeping the unprefixed one", async () => {
		const { f } = net({
			"https://b.example/robots.txt": () => new Response("", { status: 404 }),
			"https://b.example/sitemap.xml": () =>
				xml(urlset(["https://b.example/de-de/post-a", "2026-12-10T11:36"], ["https://b.example/fr-fr/post-a", "2026-12-10T11:25"], ["https://b.example/post-a", "2026-12-10T10:00"], ["https://b.example/post-b", "2026-12-09"], ["https://b.example/ja-jp/post-c", "2026-12-08"])),
		});
		const out = await webFor({}, f).map("https://b.example/", { limit: 3 });
		expect(out.pages.map((p) => p.url)).toEqual(["https://b.example/post-a", "https://b.example/post-b", "https://b.example/ja-jp/post-c"]);
	});
	it("follows robots.txt to a sitemap index and its newest child", async () => {
		const { f, seen } = net({
			"https://s.example/robots.txt": () => new Response("User-agent: *\nSitemap: https://s.example/index.xml\n"),
			"https://s.example/index.xml": () =>
				xml("<sitemapindex><sitemap><loc>https://s.example/2024.xml</loc><lastmod>2024-12-31</lastmod></sitemap><sitemap><loc>https://s.example/2026.xml</loc><lastmod>2026-12-01</lastmod></sitemap></sitemapindex>"),
			"https://s.example/2026.xml": () => xml(urlset(["https://s.example/post-2026"])),
			"https://s.example/2024.xml": () => xml(urlset(["https://s.example/post-2024"])),
		});
		const out = await webFor({}, f).map("https://s.example/", { limit: 1 });
		expect(out.pages.map((p) => p.url)).toEqual(["https://s.example/post-2026"]);
		expect(seen.some((s) => s.url.endsWith("2024.xml"))).toBe(false);
	});
	it("falls back to same-site links on the page when there is no sitemap", async () => {
		const { f } = net({
			"https://n.example/robots.txt": () => new Response("", { status: 404 }),
			"https://n.example/sitemap.xml": () => new Response("", { status: 404 }),
			"https://n.example/": () => html('<a href="/post/1">First &amp; best</a><a href="https://other.example/x">Away</a><a href="#top">Top</a>'),
		});
		const out = await webFor({}, f).map("https://n.example/");
		expect(out.pages).toEqual([{ url: "https://n.example/post/1", title: "First & best" }]);
	});
	it("maps Firecrawl and context.dev, and refuses private sites", async () => {
		const { f, seen } = net({
			"https://api.firecrawl.dev/v2/map": () => json({ success: true, links: [{ url: "https://a.example/x", title: "X" }] }),
			"https://api.context.dev/v1/web/urls": () => json({ urls: [{ url: "https://a.example/y", description: "Y" }] }),
		});
		expect((await webFor({ WEB_MAP_ORDER: "firecrawl", FIRECRAWL_API_KEY: "k" }, f).map("https://a.example", { search: "x" })).pages).toEqual([
			{ url: "https://a.example/x", title: "X" },
		]);
		expect(body(seen[0] as Seen)).toEqual({ url: "https://a.example/", limit: 30, search: "x" });
		expect((await webFor({ WEB_MAP_ORDER: "context-dev", CONTEXT_DEV_API_KEY: "k" }, f).map("https://a.example")).pages).toEqual([
			{ url: "https://a.example/y", description: "Y" },
		]);
		expect(seen[1]?.url).toContain("domain=a.example");
		await expect(webFor({}, f).map("http://192.168.1.1/")).rejects.toThrow("private");
	});
});

describe("shared web providers (packages/catalog/harness/web-providers.json)", () => {
	it("every keyed provider is one of cloud's, by id and name", () => {
		const cloud = new Map(WEB_PROVIDERS.map((p) => [p.id, p.name]));
		for (const p of sharedWeb.providers.filter((x) => !("local" in x && x.local))) {
			expect(cloud.get(p.id), p.id).toBe(p.name.replace(" (cloud)", ""));
		}
	});
});
