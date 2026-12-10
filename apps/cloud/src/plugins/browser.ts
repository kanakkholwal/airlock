import { z } from "zod";
import { webFor } from "../adapters/web";
import { carded, definePlugin } from "../harness/plugin";

/** Decision (product): one capability for the open web, since searching and reading leak the same kind of data. */
const browser = definePlugin({
	id: "browser",
	name: "Web",
	description: "Search the web, read pages and list a site's pages through the web provider store.",
	settings: z.object({
		/** Results web_search returns when the model does not ask for a number. */
		searchResults: z.number().int().min(1).max(10).default(5),
	}),
	setup(api) {
		api.registerTool({
			name: "read_page",
			capability: "browser",
			effect: "web",
			target: ({ url }) => ({ url }),
			description: "Read a public web page as markdown.",
			parameters: z.object({ url: z.url() }),
			run: async ({ env }, { url }) => {
				const { provider, page } = await webFor(env).read(url);
				const text = [`# ${page.title ?? page.url}`, `Source: ${page.url} (read with ${provider})`, "", page.markdown].join("\n");
				return carded(text, { kind: "page", url: page.url, ...(page.title ? { title: page.title } : {}), chars: page.markdown.length });
			},
		});
		api.registerTool({
			name: "web_search",
			capability: "browser",
			effect: "web",
			target: ({ query }) => ({ query }),
			description: "Search the web. Returns titles, links and short snippets; use read_page for a full page.",
			// Coerced: Workers AI models send numbers as strings ("limit": "5").
			parameters: z.object({ query: z.string().min(1).max(400), limit: z.coerce.number().int().min(1).max(10).optional() }),
			run: async ({ env, settings }, { query, limit }) => {
				const { provider, results } = await webFor(env).search(query, limit ?? settings.searchResults);
				const lines = results.map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}${r.published ? ` (${r.published})` : ""}\n   ${r.snippet}`);
				const found = results.map((r) => ({ title: r.title, url: r.url }));
				return carded([`Results from ${provider}:`, ...lines].join("\n"), { kind: "search", query, results: found });
			},
		});
		api.registerTool({
			name: "list_site_pages",
			capability: "browser",
			effect: "web",
			target: ({ url }) => ({ url }),
			description: "List pages on a website, newest first when the site says. Use it to find new posts before reading them.",
			parameters: z.object({
				url: z.url(),
				search: z.string().max(200).optional(),
				limit: z.coerce.number().int().min(1).max(100).optional(),
			}),
			run: async ({ env }, { url, search, limit }) => {
				const { provider, pages } = await webFor(env).map(url, { limit: limit ?? 30, search });
				const lines = pages.map((p) => `- ${p.url}${p.updated ? ` (updated ${p.updated})` : ""}${p.title ? ` ${p.title}` : ""}`);
				return carded([`Pages from ${provider}:`, ...lines].join("\n"), { kind: "pages", site: url, urls: pages.map((p) => p.url) });
			},
		});
	},
});
export default browser;
