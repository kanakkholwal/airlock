import { KEYLESS, WEB_PROVIDERS } from "./providers";
import { type Page, type SearchResult, type SitePage, type WebCapability, type WebContext, WebError, type WebProvider } from "./types";


const PRIVATE_HOST =
	/^(localhost|.*\.(local|internal|localhost)|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|\[(::1?|f[cd][0-9a-f:]*|fe[89ab][0-9a-f:]*)\])$/i;

/** Public http(s) pages only. Third-party readers fetch for us, so a private address must not reach them either. */
export function checkUrl(raw: string): URL {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		throw new WebError("airlock", "that is not a valid web address");
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") throw new WebError("airlock", "only http and https pages can be read");
	if (PRIVATE_HOST.test(url.hostname)) throw new WebError("airlock", "private and local addresses cannot be read");
	return url;
}

const ORDER_ENV = { search: "WEB_SEARCH_ORDER", read: "WEB_READ_ORDER", map: "WEB_MAP_ORDER" } as const;

/**
 * Decision (product): with nothing configured, reading is the built-in fetch then Browser Run, and
 * search is Cloudflare Web Search (needs AI Gateway credits) then context.dev's keyless tier, so search
 * works on a fresh account. A key puts that provider first. `WEB_*_ORDER` (comma-separated ids) overrides.
 */
export function orderFor(ctx: WebContext, cap: WebCapability): WebProvider[] {
	const able = WEB_PROVIDERS.filter((p) => p[cap]);
	const listed = ctx.env[ORDER_ENV[cap]]
		?.split(",")
		.map((s) => s.trim())
		.filter(Boolean);
	if (listed?.length) {
		return listed.flatMap((id) => able.filter((p) => p.id === id && (p.ready(ctx) || KEYLESS.has(p.id))));
	}
	const builtIn = able.filter((p) => !p.key && p.ready(ctx));
	const keyed = able.filter((p) => p.key && p.ready(ctx));
	const keylessLast = cap === "search" ? able.filter((p) => p.key && !p.ready(ctx) && KEYLESS.has(p.id)) : [];
	return cap === "search" ? [...keyed, ...builtIn, ...keylessLast] : [...builtIn, ...keyed];
}

const SETUP_HINT = "To fix: add a search key (for example BRAVE_API_KEY or TAVILY_API_KEY) or AI Gateway credits.";

async function firstThatWorks<T>(providers: WebProvider[], what: string, attempt: (p: WebProvider) => Promise<T>): Promise<{ provider: string; value: T }> {
	if (!providers.length) throw new WebError("airlock", `no ${what} provider is set up. ${what === "search" ? SETUP_HINT : ""}`.trim());
	const failures: string[] = [];
	for (const p of providers) {
		try {
			return { provider: p.id, value: await attempt(p) };
		} catch (e) {
			failures.push(e instanceof WebError ? e.message : `${p.id}: ${(e as Error).message}`);
		}
	}
	const hint = what === "search" ? ` ${SETUP_HINT}` : "";
	throw new WebError("airlock", `every ${what} provider failed (${failures.join("; ")}).${hint}`);
}

export interface Web {
	search(query: string, limit?: number): Promise<{ provider: string; results: SearchResult[] }>;
	read(url: string): Promise<{ provider: string; page: Page }>;
	/** Pages on a site, newest first when the site says; for "what is new on this blog". */
	map(url: string, opts?: { limit?: number; search?: string }): Promise<{ provider: string; pages: SitePage[] }>;
	/** The store listing: what exists, what is set up, what each costs. */
	providers(): { id: string; name: string; note: string; can: WebCapability[]; ready: boolean; key?: string; signup?: string }[];
}

export function webFor(env: Partial<Env>, doFetch?: typeof fetch): Web {
	// Workers throws "Illegal invocation" when fetch runs with `this` set to our context object.
	const ctx: WebContext = { env, fetch: doFetch ?? ((input, init) => fetch(input, init)) };
	return {
		async search(query, limit = 5) {
			const out = await firstThatWorks(orderFor(ctx, "search"), "search", async (p) => {
				const results = (await p.search?.(ctx, query, limit)) ?? [];
				if (!results.length) throw new WebError(p.id, "no results");
				return results.slice(0, limit);
			});
			return { provider: out.provider, results: out.value };
		},
		async read(url) {
			const safe = checkUrl(url).toString();
			const out = await firstThatWorks(orderFor(ctx, "read"), "page reader", async (p) => {
				const page = await p.read?.(ctx, safe);
				if (!page) throw new WebError(p.id, "cannot read pages");
				return page;
			});
			return { provider: out.provider, page: out.value };
		},
		async map(url, opts = {}) {
			const safe = checkUrl(url).toString();
			const limit = Math.min(Math.max(opts.limit ?? 30, 1), 200);
			const out = await firstThatWorks(orderFor(ctx, "map"), "site map", async (p) => {
				const pages = (await p.map?.(ctx, safe, { limit, search: opts.search })) ?? [];
				if (!pages.length) throw new WebError(p.id, "no pages found");
				return pages;
			});
			return { provider: out.provider, pages: out.value };
		},
		providers: () =>
			WEB_PROVIDERS.map((p) => ({
				id: p.id,
				name: p.name,
				note: p.note,
				can: (["search", "read", "map"] as const).filter((cap) => p[cap]),
				ready: p.ready(ctx),
				...(p.key ? { key: p.key } : {}),
				...(p.signup ? { signup: p.signup } : {}),
			})),
	};
}
