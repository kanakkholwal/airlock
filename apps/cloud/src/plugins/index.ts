import { createHarness } from "../harness/harness";
import ai from "./ai";
import browser from "./browser";

/** Adding a capability means adding one file here and listing it. */
export const harness = createHarness([ai, browser]);
