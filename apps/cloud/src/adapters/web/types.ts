export interface SearchResult {
	title: string;
	url: string;
	snippet: string;
	published?: string;
}

export interface Page {
	url: string;
	title?: string;
	markdown: string;
}

/** One page found on a site, for picking what to read next. */
export interface SitePage {
	url: string;
	title?: string;
	description?: string;
	/** From the sitemap's lastmod, when the site gives one. */
	updated?: string;
}

export type WebCapability = "search" | "read" | "map";

/** Everything an adapter may touch: env for keys and bindings, fetch so tests can fake the network. */
export interface WebContext {
	env: Partial<Env>;
	fetch: typeof fetch;
}

/** Key names live here so the listing, the adapters and `.dev.vars.example` agree. */
export type WebKey =
	| "BRAVE_API_KEY"
	| "SERPAPI_API_KEY"
	| "CONTEXT_DEV_API_KEY"
	| "EXA_API_KEY"
	| "TAVILY_API_KEY"
	| "FIRECRAWL_API_KEY"
	| "JINA_API_KEY";

/** One entry in the provider store. Adding a provider means adding one object to the list. */
export interface WebProvider {
	id: string;
	name: string;
	/** Shown in the store so a person knows what a choice costs before they add a key. */
	note: string;
	key?: WebKey;
	signup?: string;
	/** Configured: has its key or binding. Built-ins answer from env bindings, not a key. */
	ready(ctx: WebContext): boolean;
	search?(ctx: WebContext, query: string, limit: number): Promise<SearchResult[]>;
	read?(ctx: WebContext, url: string): Promise<Page>;
	/** Pages on the site at `url`; `search` narrows to pages about a topic when the provider can. */
	map?(ctx: WebContext, url: string, opts: { limit: number; search?: string }): Promise<SitePage[]>;
}

export class WebError extends Error {
	constructor(
		readonly provider: string,
		message: string,
	) {
		super(`${provider}: ${message}`);
		this.name = "WebError";
	}
}
