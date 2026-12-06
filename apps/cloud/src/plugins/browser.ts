import { z } from "zod";
import type { Plugin } from "../harness/plugin";

const browser: Plugin = (api) => {
	api.registerTool({
		name: "read_page",
		capability: "browser",
		description: "Read a web page as markdown.",
		parameters: z.object({ url: z.url() }),
		run: async () => {
			throw new Error("read_page is not wired to Browser Rendering yet.");
		},
	});
};
export default browser;
