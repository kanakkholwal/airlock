import { MCP_CAPABILITY } from "../harness/agent";
import type { Plugin } from "../harness/plugin";

/** The tools arrive per agent from the MCP servers the person connects; see runtime.ts. */
const mcp: Plugin = (api) => {
	api.declareCapability(MCP_CAPABILITY, "tools from MCP servers the person connects to this agent (judged by each tool's own hints)");
};
export default mcp;
