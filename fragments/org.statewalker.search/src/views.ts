// The search view, one per member (`params.user`): a query field (everywhere, or under a folder)
// and the blocks found, each opening its document in its editor. Its actions run the fragment's
// commands as their caller, so it shows only what that member may read; a failure shows as
// `status`. Its tab's title and icon come with the view type; one component of the client half
// draws its data.

import { viewType } from "@statewalker/core.sdk";
import { OpenResource } from "@statewalker/system.files/api";
import { SEARCH_PANEL, SEARCH_TYPE, Search } from "./api.js";

const failure = (e: unknown) => String((e as Error)?.message ?? e);

export const views = () => [
  viewType({
    type: SEARCH_TYPE,
    title: "Search",
    icon: "search",
    // with the explorer: a found document opens in the centre, the results stay in view
    place: [
      { beside: "system.explorer/explorer", side: "tab" },
      { zone: "side", width: 340 },
    ],
    data: ["query", "under", "results", "busy", "status", "labels"],
    async load(object, ctx) {
      object.data.query ??= "";
      object.data.under ??= "";
      object.data.results ??= null;
      object.data.busy ??= false;
      object.data.status ??= "";
      object.data.labels = {
        query: await ctx.t("view.query", "Search the projects"),
        under: await ctx.t("view.under", "Under a folder (resource://…), everywhere when empty"),
        search: await ctx.t("view.search", "Search"),
        searching: await ctx.t("view.searching", "Searching…"),
        empty: await ctx.t("view.empty", "Type words to find them in the projects' files."),
        none: await ctx.t("view.none", "Nothing matches."),
        lines: await ctx.t("view.lines", "lines {start}–{end}"),
        open: await ctx.t("view.open", "Open"),
      };
    },
    components: () => [{ id: "root", component: SEARCH_PANEL }],
    actions: {
      async search({ object, input, ctx }) {
        const query = String(input.query ?? "");
        const under = String(input.under ?? "").trim();
        object.data.query = query;
        object.data.busy = true;
        try {
          object.data.results = (
            await ctx.runtime.run(Search, { query, ...(under ? { under } : {}), limit: 50 })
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
      async open({ object, input, ctx }) {
        try {
          await ctx.runtime.run(OpenResource, { uri: String(input.uri) });
        } catch (e) {
          object.data.status = failure(e);
        }
      },
    },
  }),
];
