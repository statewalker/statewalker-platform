// The search view, one per member (`params.user`): a query field (everywhere, or under a folder)
// and the blocks found, each opening its document in its editor. Its actions run the fragment's
// commands as their caller, so it shows only what that member may read; a failure shows as
// `status`. One component of the client half draws it.

import { viewType } from "@statewalker/core.kernel";
import { OpenResource } from "@statewalker/system.files/api";
import { SEARCH_PANEL, SEARCH_TYPE, Search } from "./api.js";
import { textsOf } from "./commands.js";

const failure = (e: unknown) => String((e as Error)?.message ?? e);

export const views = () => [
  viewType({
    type: SEARCH_TYPE,
    data: ["title", "query", "under", "results", "busy", "status", "labels"],
    async load(object, scope) {
      const t = await textsOf(scope);
      object.data.title = t("view.title", "Search");
      object.data.query ??= "";
      object.data.under ??= "";
      object.data.results ??= null;
      object.data.busy ??= false;
      object.data.status ??= "";
      object.data.labels = {
        query: t("view.query", "Search the projects"),
        under: t("view.under", "Under a folder (resource://…), everywhere when empty"),
        search: t("view.search", "Search"),
        searching: t("view.searching", "Searching…"),
        empty: t("view.empty", "Type words to find them in the projects' files."),
        none: t("view.none", "Nothing matches."),
        lines: t("view.lines", "lines {start}–{end}"),
        open: t("view.open", "Open"),
      };
    },
    components: () => [{ id: "root", component: SEARCH_PANEL }],
    actions: {
      async search({ object, input, scope }) {
        const query = String(input.query ?? "");
        const under = String(input.under ?? "").trim();
        object.data.query = query;
        object.data.busy = true;
        try {
          object.data.results = (
            await scope.runtime.run(Search, { query, ...(under ? { under } : {}), limit: 50 })
          ).results;
          // only a folder they may search: the view never holds a URI hidden from its member
          object.data.under = under;
          object.data.status = "";
        } catch (e) {
          object.data.results = null;
          object.data.status = failure(e);
        } finally {
          object.data.busy = false;
        }
      },
      /** Opens a found document in its editor. */
      async open({ object, input, scope }) {
        try {
          await scope.runtime.run(OpenResource, { uri: String(input.uri) });
        } catch (e) {
          object.data.status = failure(e);
        }
      },
    },
  }),
];
