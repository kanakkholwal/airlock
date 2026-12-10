import { MCP_CAPABILITY } from "../harness/agent";
import { definePlugin } from "../harness/plugin";

/** The tools arrive per agent from the MCP servers the person connects; see runtime.ts. */
const mcp = definePlugin({
	id: "mcp",
	name: "MCP servers",
	description: "Tools from MCP servers the person connects to an agent.",
	setup(api) {
		api.declareCapability(MCP_CAPABILITY, "tools from MCP servers the person connects to this agent (judged by each tool's own hints)");
	},
});
export default mcp;
