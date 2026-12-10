import { createHarness } from "../harness/harness";
import agents from "./agents";
import ai from "./ai";
import browser from "./browser";
import email from "./email";
import mcp from "./mcp";
import memory from "./memory";

/** Adding a capability means adding one file here and listing it. */
export const harness = createHarness([ai, browser, agents, email, memory, mcp]);
