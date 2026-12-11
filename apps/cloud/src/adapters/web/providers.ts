import { type Page, type SitePage, type WebContext, WebError, type WebProvider } from "./types";

const TIMEOUT_MS = 20_000;
const MAX_PAGE_BYTES = 3_000_000;
const UA = "Mozilla/5.0 (compatible; Airlock/1.0)";

async function call<T>(ctx: WebContext, provider: string, url: string, init: RequestInit = {}): Promise<T> {
	let res: Response;
	try {
		res = await ctx.fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
	} catch (e) {
		throw new WebError(provider, (e as Error).message);
	}
	if (!res.ok) throw new WebError(provider, `HTTP ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
	return (await res.json()) as T;
}

const post = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
	method: "POST",
	headers: { "content-type": "application/json", ...headers },
	body: JSON.stringify(body),
});

const bearer = (key: string | undefined): Record<string, string> => (key ? { authorization: `Bearer ${key}` } : {});

async function readCapped(res: Response): Promise<Uint8Array> {
	const reader = res.body?.getReader();
	if (!reader) return new Uint8Array();
	const chunks: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > MAX_PAGE_BYTES) {
			await reader.cancel();
			break;
		}
		chunks.push(value);
	}
	const out = new Uint8Array(Math.min(size, MAX_PAGE_BYTES));
	let at = 0;
	for (const c of chunks) {
		out.set(c.subarray(0, out.length - at), at);
		at += c.byteLength;
	}
	return out;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };

/** Last resort when Workers AI conversion is unavailable: readable text, not faithful markdown. */
export function htmlToText(html: string): string {
	return html
		.replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, "")
		.replace(/<!--[\s\S]*?-->/g, "")
		.replace(/<h([1-6])[^>]*>/gi, (_, n) => `\n\n${"#".repeat(Number(n))} `)
		.replace(/<li[^>]*>/gi, "\n- ")
		.replace(/<(br|\/p|\/div|\/h[1-6]|\/li|\/tr|\/section|\/article)[^>]*>/gi, "\n")
		.replace(/<[^>]+>/g, "")
		.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e) => ENTITIES[e] ?? "")
		.replace(/[ \t]+/g, " ")
		.replace(/\n\s*\n\s*\n+/g, "\n\n")
		.trim();
}

const titleOf = (html: string) => html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g, " ").trim();

/** Under this, a page was probably built by JavaScript; the next reader (a real browser) gets a turn. */
const MIN_PAGE_CHARS = 200;

const direct: WebProvider = {
	id: "fetch",
	name: "Direct fetch",
	note: "Built in, free. Fetches the page and converts it with Workers AI. Cannot run JavaScript.",
	ready: () => true,
	async read(ctx, url) {
		let res: Response;
		try {
			res = await ctx.fetch(url, {
				headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml,text/plain,application/pdf;q=0.9,*/*;q=0.5" },
				redirect: "follow",
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
		} catch (e) {
			throw new WebError("fetch", (e as Error).message);
		}
		if (!res.ok) throw new WebError("fetch", `HTTP ${res.status}`);
		const type = (res.headers.get("content-type") ?? "").toLowerCase();
		const bytes = await readCapped(res);
		const finalUrl = res.url || url;
		const isPdf = type.includes("pdf");
		const text = isPdf ? "" : new TextDecoder().decode(bytes);
		if (!isPdf && !type.includes("html")) {
			if (type.startsWith("text/") || type.includes("json") || type.includes("xml")) return { url: finalUrl, markdown: text };
			throw new WebError("fetch", `cannot read ${type || "unknown content"}`);
		}
		let markdown = "";
		if (ctx.env.AI) {
			const blob = new Blob([bytes], { type: isPdf ? "application/pdf" : "text/html" });
			const out = await ctx.env.AI.toMarkdown({ name: isPdf ? "document.pdf" : "page.html", blob }).catch(() => null);
			if (out && out.format !== "error") markdown = out.data;
		}
		if (!markdown && !isPdf) markdown = htmlToText(text);
		if (markdown.trim().length < MIN_PAGE_CHARS) throw new WebError("fetch", "the page had almost no text; it may need a browser");
		return { url: finalUrl, title: isPdf ? undefined : titleOf(text), markdown };
	},
};

const browser: WebProvider = {
	id: "browser",
	name: "Cloudflare Browser Run",
	note: "Built in. Renders JavaScript. Free plan: 10 browser minutes a day, one page every 10 seconds.",
	ready: (ctx) => Boolean(ctx.env.BROWSER),
	async read(ctx, url) {
		if (!ctx.env.BROWSER) throw new WebError("browser", "no BROWSER binding");
		const res = await ctx.env.BROWSER.quickAction("markdown", { url });
		const body = (await res.json().catch(() => null)) as { success?: boolean; result?: string; errors?: { message: string }[] } | null;
		if (!res.ok || !body?.success || typeof body.result !== "string") {
			throw new WebError("browser", body?.errors?.[0]?.message ?? `HTTP ${res.status}`);
		}
		return { url, markdown: body.result };
	},
};

const cloudflare: WebProvider = {
	id: "cloudflare",
	name: "Cloudflare Web Search",
	note: "Built in, no key. Billed per query from AI Gateway credits at the search provider's list price.",
	ready: (ctx) => Boolean(ctx.env.AI),
	async search(ctx, query, limit) {
		if (!ctx.env.AI) throw new WebError("cloudflare", "no AI binding");
		const res = await ctx.env.AI.websearch({
			gatewayId: ctx.env.AI_GATEWAY_ID?.trim() || "default",
			query,
			limit,
			...(ctx.env.WEB_SEARCH_CF_PROVIDER ? { provider: ctx.env.WEB_SEARCH_CF_PROVIDER } : {}),
		});
		if (res.status === 402) throw new WebError("cloudflare", "needs AI Gateway credits on the Cloudflare account");
		if (!res.ok) throw new WebError("cloudflare", `HTTP ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
		const body = (await res.json()) as { items?: { url: string; title?: string; description?: string }[] };
		return (body.items ?? []).map((r) => ({ title: r.title ?? r.url, url: r.url, snippet: r.description ?? "" }));
	},
};

async function fetchText(ctx: WebContext, url: string): Promise<string | null> {
	try {
		const res = await ctx.fetch(url, { headers: { "user-agent": UA }, redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) });
		return res.ok ? new TextDecoder().decode(await readCapped(res)) : null;
	} catch {
		return null;
	}
}

const xmlText = (s: string) => s.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").trim();

/** `<url>` or `<sitemap>` entries with their lastmod, newest first; entries without one keep their order last. */
function sitemapEntries(xml: string, tag: "url" | "sitemap"): SitePage[] {
	const pattern = tag === "url" ? /<url>([\s\S]*?)<\/url>/gi : /<sitemap>([\s\S]*?)<\/sitemap>/gi;
	const blocks = [...xml.matchAll(pattern)].map((m) => m[1] ?? "");
	const entries = blocks.flatMap((b) => {
		const loc = b.match(/<loc>([\s\S]*?)<\/loc>/i)?.[1];
		const updated = b.match(/<lastmod>([\s\S]*?)<\/lastmod>/i)?.[1];
		return loc ? [{ url: xmlText(loc), ...(updated ? { updated: xmlText(updated) } : {}) }] : [];
	});
	return entries.sort((a, b) => (b.updated ?? "").localeCompare(a.updated ?? ""));
}

/** `/de-de/post` and `/post` are one page in two languages; this is the key they share. */
const LOCALE_PREFIX = /^\/[a-z]{2}(?:-[a-z]{2,4})?(?=\/)/i;
const pageKey = (url: string) => {
	const u = new URL(url);
	return `${u.origin}${u.pathname.replace(LOCALE_PREFIX, "")}`;
};

/** Keeps one entry per page across translations: the unprefixed one when the site has it. */
function oneLanguage(pages: SitePage[]): SitePage[] {
	const byKey = new Map<string, SitePage>();
	for (const page of pages) {
		const key = pageKey(page.url);
		const kept = byKey.get(key);
		const prefixed = (p: SitePage) => LOCALE_PREFIX.test(new URL(p.url).pathname);
		if (!kept || (prefixed(kept) && !prefixed(page))) byKey.set(key, { ...page, ...(kept?.updated && !page.updated ? { updated: kept.updated } : {}) });
	}
	return [...byKey.values()];
}

/** A paid map API's pages, trimmed to `limit` with empty fields left out. */
const sitePages = (pages: SitePage[] | undefined, limit: number): SitePage[] =>
	(pages ?? []).slice(0, limit).map(({ url, title, description }) => ({ url, ...(title ? { title } : {}), ...(description ? { description } : {}) }));

const about = (text: string, search?: string) => !search || search.toLowerCase().split(/\s+/).some((w) => w && text.toLowerCase().includes(w));

/** Sitemaps fetched at most, so a site with hundreds of sitemap files cannot stall a run. */
const MAX_SITEMAPS = 5;

const siteMap: WebProvider = {
	id: "sitemap",
	name: "Sitemap and links",
	note: "Built in, free. Reads the site's sitemap (newest first), or the links on the page when there is none.",
	ready: () => true,
	async map(ctx, url, { limit, search }) {
		const origin = new URL(url).origin;
		const robots = (await fetchText(ctx, `${origin}/robots.txt`)) ?? "";
		const declared = [...robots.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1] ?? "");
		const queue = declared.length ? declared : [`${origin}/sitemap.xml`];
		const found = new Map<string, SitePage>();
		// Counted after translations collapse, so a multilingual site still yields `limit` distinct pages.
		for (let fetched = 0; queue.length && fetched < MAX_SITEMAPS && oneLanguage([...found.values()]).length < limit; fetched++) {
			const xml = await fetchText(ctx, queue.shift() ?? "");
			if (!xml) continue;
			if (/<sitemapindex/i.test(xml)) {
				queue.push(...sitemapEntries(xml, "sitemap").map((e) => e.url));
				continue;
			}
			for (const page of sitemapEntries(xml, "url")) if (about(page.url, search)) found.set(page.url, page);
		}
		if (!found.size) {
			const html = (await fetchText(ctx, url)) ?? "";
			for (const m of html.matchAll(/<a\s[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
				let link: URL;
				try {
					link = new URL((m[1] ?? "").replace(/&amp;/g, "&"), url);
				} catch {
					continue;
				}
				const title = htmlToText(m[2] ?? "").slice(0, 120);
				if (link.origin === origin && about(`${link.href} ${title}`, search)) found.set(link.href, { url: link.href, ...(title ? { title } : {}) });
			}
		}
		if (!found.size) throw new WebError("sitemap", "found no sitemap and no links on the page");
		return oneLanguage([...found.values()]).slice(0, limit);
	},
};

const brave: WebProvider = {
	id: "brave",
	name: "Brave Search",
	note: "Independent index. Needs BRAVE_API_KEY.",
	key: "BRAVE_API_KEY",
	signup: "https://api-dashboard.search.brave.com/",
	ready: (ctx) => Boolean(ctx.env.BRAVE_API_KEY),
	async search(ctx, query, limit) {
		const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${Math.min(limit, 20)}`;
		type R = { web?: { results?: { title: string; url: string; description?: string; page_age?: string }[] } };
		const body = await call<R>(ctx, "brave", url, { headers: { accept: "application/json", "x-subscription-token": ctx.env.BRAVE_API_KEY ?? "" } });
		return (body.web?.results ?? []).map((r) => ({ title: r.title, url: r.url, snippet: r.description ?? "", ...(r.page_age ? { published: r.page_age } : {}) }));
	},
};

const serpapi: WebProvider = {
	id: "serpapi",
	name: "SerpAPI (Google results)",
	note: "Google results. Free plan 250 searches a month. Needs SERPAPI_API_KEY.",
	key: "SERPAPI_API_KEY",
	signup: "https://serpapi.com/",
	ready: (ctx) => Boolean(ctx.env.SERPAPI_API_KEY),
	async search(ctx, query, limit) {
		const url = `https://serpapi.com/search?engine=google&q=${encodeURIComponent(query)}&api_key=${encodeURIComponent(ctx.env.SERPAPI_API_KEY ?? "")}`;
		type R = { organic_results?: { title: string; link: string; snippet?: string; date?: string }[] };
		const body = await call<R>(ctx, "serpapi", url);
		return (body.organic_results ?? []).slice(0, limit).map((r) => ({ title: r.title, url: r.link, snippet: r.snippet ?? "", ...(r.date ? { published: r.date } : {}) }));
	},
};

const contextDev: WebProvider = {
	id: "context-dev",
	name: "context.dev",
	note: "Search and page reading. Free plan 1,000 credits a month. Works without a key at a low rate if listed explicitly.",
	key: "CONTEXT_DEV_API_KEY",
	signup: "https://context.dev/",
	ready: (ctx) => Boolean(ctx.env.CONTEXT_DEV_API_KEY),
	async search(ctx, query, limit) {
		type R = { results?: { url: string; title?: string; description?: string }[] };
		const body = await call<R>(ctx, "context-dev", "https://api.context.dev/v1/web/search", post({ query, numResults: limit }, bearer(ctx.env.CONTEXT_DEV_API_KEY)));
		return (body.results ?? []).map((r) => ({ title: r.title ?? r.url, url: r.url, snippet: r.description ?? "" }));
	},
	async read(ctx, url) {
		type R = { markdown?: { data?: string }; title?: string };
		const body = await call<R>(ctx, "context-dev", "https://api.context.dev/v1/web/scrape", post({ url, formats: { markdown: true }, sharedParams: { mainContentOnly: true } }, bearer(ctx.env.CONTEXT_DEV_API_KEY)));
		if (!body.markdown?.data) throw new WebError("context-dev", "no markdown returned");
		return { url, title: body.title, markdown: body.markdown.data };
	},
	async map(ctx, url, { limit, search }) {
		const q = new URLSearchParams({ domain: new URL(url).hostname, maxLinks: String(limit), ...(search ? { search } : {}) });
		type R = { urls?: SitePage[] };
		const body = await call<R>(ctx, "context-dev", `https://api.context.dev/v1/web/urls?${q}`, { headers: bearer(ctx.env.CONTEXT_DEV_API_KEY) });
		return sitePages(body.urls, limit);
	},
};

const exa: WebProvider = {
	id: "exa",
	name: "Exa",
	note: "Neural search, good for research. Needs EXA_API_KEY.",
	key: "EXA_API_KEY",
	signup: "https://exa.ai/",
	ready: (ctx) => Boolean(ctx.env.EXA_API_KEY),
	async search(ctx, query, limit) {
		// Highlights, not full text: shorter, about the query, and billed the same per page.
		type R = { results?: { title?: string; url: string; highlights?: string[]; text?: string; publishedDate?: string }[] };
		const body = await call<R>(ctx, "exa", "https://api.exa.ai/search", post({ query, numResults: limit, contents: { highlights: { maxCharacters: 400 } } }, { "x-api-key": ctx.env.EXA_API_KEY ?? "" }));
		return (body.results ?? []).map((r) => ({
			title: r.title ?? r.url,
			url: r.url,
			snippet: (r.highlights?.join(" ... ") || r.text || "").slice(0, 400),
			...(r.publishedDate ? { published: r.publishedDate } : {}),
		}));
	},
	async read(ctx, url) {
		type R = { results?: { title?: string; url: string; text?: string }[] };
		const body = await call<R>(ctx, "exa", "https://api.exa.ai/contents", post({ urls: [url], text: true }, { "x-api-key": ctx.env.EXA_API_KEY ?? "" }));
		const page = body.results?.[0];
		if (!page?.text) throw new WebError("exa", "no text returned");
		return { url, title: page.title, markdown: page.text };
	},
};

const tavily: WebProvider = {
	id: "tavily",
	name: "Tavily",
	note: "Search built for agents. Free plan 1,000 credits a month. Needs TAVILY_API_KEY.",
	key: "TAVILY_API_KEY",
	signup: "https://tavily.com/",
	ready: (ctx) => Boolean(ctx.env.TAVILY_API_KEY),
	async search(ctx, query, limit) {
		type R = { results?: { title: string; url: string; content?: string; published_date?: string | null }[] };
		const body = await call<R>(ctx, "tavily", "https://api.tavily.com/search", post({ query, max_results: Math.min(limit, 20) }, bearer(ctx.env.TAVILY_API_KEY)));
		return (body.results ?? []).map((r) => ({ title: r.title, url: r.url, snippet: r.content ?? "", ...(r.published_date ? { published: r.published_date } : {}) }));
	},
	async read(ctx, url) {
		type R = { results?: { url: string; raw_content?: string }[]; failed_results?: { url: string; error: string }[] };
		const body = await call<R>(ctx, "tavily", "https://api.tavily.com/extract", post({ urls: [url], format: "markdown" }, bearer(ctx.env.TAVILY_API_KEY)));
		const page = body.results?.[0];
		if (!page?.raw_content) throw new WebError("tavily", body.failed_results?.[0]?.error ?? "no content returned");
		return { url, markdown: page.raw_content };
	},
};

const firecrawl: WebProvider = {
	id: "firecrawl",
	name: "Firecrawl",
	note: "Search and scraping with JavaScript rendering. Needs FIRECRAWL_API_KEY.",
	key: "FIRECRAWL_API_KEY",
	signup: "https://www.firecrawl.dev/referral?rid=Z67ZN2KY",
	ready: (ctx) => Boolean(ctx.env.FIRECRAWL_API_KEY),
	async search(ctx, query, limit) {
		type R = { data?: { web?: { title?: string; url: string; description?: string }[] } };
		const body = await call<R>(ctx, "firecrawl", "https://api.firecrawl.dev/v2/search", post({ query, limit }, bearer(ctx.env.FIRECRAWL_API_KEY)));
		return (body.data?.web ?? []).map((r) => ({ title: r.title ?? r.url, url: r.url, snippet: r.description ?? "" }));
	},
	async read(ctx, url) {
		type R = { data?: { markdown?: string; metadata?: { title?: string } } };
		const body = await call<R>(ctx, "firecrawl", "https://api.firecrawl.dev/v2/scrape", post({ url, formats: [{ type: "markdown" }] }, bearer(ctx.env.FIRECRAWL_API_KEY)));
		if (!body.data?.markdown) throw new WebError("firecrawl", "no markdown returned");
		return { url, title: body.data.metadata?.title, markdown: body.data.markdown };
	},
	async map(ctx, url, { limit, search }) {
		type R = { links?: SitePage[] };
		const body = await call<R>(ctx, "firecrawl", "https://api.firecrawl.dev/v2/map", post({ url, limit, ...(search ? { search } : {}) }, bearer(ctx.env.FIRECRAWL_API_KEY)));
		return sitePages(body.links, limit);
	},
};

const jina: WebProvider = {
	id: "jina",
	name: "Jina Reader",
	note: "Page reading only. Works without a key at 20 pages a minute; JINA_API_KEY raises the limit.",
	key: "JINA_API_KEY",
	signup: "https://jina.ai/reader",
	ready: (ctx) => Boolean(ctx.env.JINA_API_KEY),
	async read(ctx, url): Promise<Page> {
		let res: Response;
		try {
			res = await ctx.fetch(`https://r.jina.ai/${url}`, { headers: bearer(ctx.env.JINA_API_KEY), signal: AbortSignal.timeout(TIMEOUT_MS) });
		} catch (e) {
			throw new WebError("jina", (e as Error).message);
		}
		if (!res.ok) throw new WebError("jina", `HTTP ${res.status}`);
		return { url, markdown: await res.text() };
	},
};

/** The provider store, in default preference order within each capability. */
export const WEB_PROVIDERS: readonly WebProvider[] = [direct, browser, siteMap, cloudflare, brave, serpapi, contextDev, exa, tavily, firecrawl, jina];

/** Providers that answer without a key when named explicitly in an order list. */
export const KEYLESS = new Set(["context-dev", "jina"]);

