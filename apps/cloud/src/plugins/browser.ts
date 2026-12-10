import { z } from "zod";
import { webFor } from "../adapters/web";
import type { Plugin } from "../harness/plugin";

/** Decision (product): one capability for the open web, since searching and reading leak the same kind of data. */
const browser: Plugin = (api) => {
	api.registerTool({
		name: "read_page",
		capability: "browser",
		effect: "web",
		target: ({ url }) => ({ url }),
		description: "Read a public web page as markdown.",
		parameters: z.object({ url: z.url() }),
		run: async ({ env }, { url }) => {
			const { provider, page } = await webFor(env).read(url);
			return [`# ${page.title ?? page.url}`, `Source: ${page.url} (read with ${provider})`, "", page.markdown].join("\n");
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
		run: async ({ env }, { query, limit }) => {
			const { provider, results } = await webFor(env).search(query, limit ?? 5);
			const lines = results.map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}${r.published ? ` (${r.published})` : ""}\n   ${r.snippet}`);
			return [`Results from ${provider}:`, ...lines].join("\n");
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
			return [`Pages from ${provider}:`, ...lines].join("\n");
		},
	});
};
export default browser;
