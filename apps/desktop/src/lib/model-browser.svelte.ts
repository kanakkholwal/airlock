import type { BrowseTab, CloudKind, LocalSource, LocalType } from "./model-browser";

/**
 * View state of the Models page. It outlives the page, so leaving and coming back keeps the
 * filters and the open model. Other screens deep link with `?tab`, `?type` and `?account`.
 */
class ModelBrowser {
  tab = $state<BrowseTab>("local");
  type = $state<LocalType>("chat");
  source = $state<LocalSource>("all");
  downloadedOnly = $state(false);
  // Chat first: most account models (classifiers, embeddings) are not something to pick here.
  kind = $state<CloudKind>("chat");
  account = $state("all");
  cloudQuery = $state("");
  /** The row the person picked. Null means "first in the list" on wide windows, the list on narrow. */
  selected = $state<string | null>(null);

  applyParams(params: URLSearchParams) {
    const tab = params.get("tab");
    if (tab === "local" || tab === "cloud") this.tab = tab;
    const type = params.get("type");
    if (type === "chat" || type === "vision" || type === "dictation") {
      this.tab = "local";
      this.type = type;
    }
    const account = params.get("account");
    if (account) {
      this.tab = "cloud";
      this.account = account;
    }
    if (tab || type || account) this.selected = null;
  }
}

export const modelBrowser = new ModelBrowser();
