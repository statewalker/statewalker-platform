// The search view, one per member (`params.user`): a query field (everywhere, or under a folder)
// and the blocks found, each opening its document in its editor. Its actions run the fragment's
// commands as their caller, so it shows only what that member may read; a failure shows as
// `status`. Before a search it lists what a search reads: each project's files read and those left
// out, with why (`reading`, asked by the page as its member, never when the view loads as the
// runtime). Its tab's title and icon come with the view type; one component of the client half
// draws its data.

import { type Ctx, viewType } from "@statewalker/core.sdk";
import { OpenResource } from "@statewalker/system.files/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { Reindex, SEARCH_PANEL, SEARCH_TYPE, Search, Status, Unread } from "./api.js";

const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** What a search reads, project by project, as the caller sees it. */
async function readingOf(ctx: Ctx) {
  const [{ indexes }, unread] = await Promise.all([
    ctx.runtime.run(Status, {}),
    ctx.runtime.run(Unread, {}),
  ]);
  const left = new Map(unread.indexes.map((u) => [u.project, u]));
  return indexes.map(({ project, documents, indexed }) => {
    const { files = [], total = 0, partial = false } = left.get(project) ?? {};
    return { project, documents, ...(indexed ? { indexed } : {}), files, total, partial };
  });
}

export const views = () => [
  viewType({
    type: SEARCH_TYPE,
    title: "Search",
    icon: "search",
    data: ["query", "under", "results", "busy", "status", "reading", "rereading", "labels"],
    async load(object, ctx) {
      object.data.query ??= "";
      object.data.under ??= "";
      object.data.results ??= null;
      object.data.busy ??= false;
      object.data.status ??= "";
      object.data.reading ??= null;
      object.data.rereading ??= "";
      object.data.labels = {
        query: await ctx.t("view.query", "Search the projects"),
        under: await ctx.t("view.under", "Under a folder (resource://…), everywhere when empty"),
        search: await ctx.t("view.search", "Search"),
        searching: await ctx.t("view.searching", "Searching…"),
        empty: await ctx.t("view.empty", "Type words to find them in the projects' files."),
        none: await ctx.t("view.none", "Nothing matches."),
        lines: await ctx.t("view.lines", "lines {start}–{end}"),
        open: await ctx.t("view.open", "Open"),
        reading: await ctx.t("view.reading", "What search reads"),
        readingHint: await ctx.t(
          "view.readingHint",
          "Text files only. A file that changes is read again on its own.",
        ),
        read: await ctx.t("view.read", "Files read: {count}"),
        notYet: await ctx.t("view.notYet", "Not read yet: the first search reads it"),
        checked: await ctx.t("view.checked", "checked {when}"),
        unread: await ctx.t("view.unread", "Files not read: {count}"),
        more: await ctx.t("view.more", "and {count} more"),
        partial: await ctx.t(
          "view.partial",
          "This project has too many files: some are not read and not listed here.",
        ),
        kind: await ctx.t("view.kind", "not a text file"),
        size: await ctx.t("view.size", "larger than 2 MB"),
        again: await ctx.t("view.again", "Read again"),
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
      /** Lists what a search reads, for the member looking. */
      async look({ object, ctx }) {
        try {
          object.data.reading = await readingOf(ctx);
        } catch (e) {
          object.data.status = failure(e);
        }
      },
      /** Reads every file of a project again, and says so to who asked. */
      async read({ object, input, ctx }) {
        const under = String(input.project ?? "");
        object.data.rereading = under;
        try {
          const { indexes } = await ctx.runtime.run(Reindex, { under, force: true });
          object.data.reading = await readingOf(ctx);
          object.data.status = "";
          const done = indexes.find((i) => i.project === under);
          const user = ctx.runtime.principal().user;
          if (done && user && ctx.workspace.registry.has(Workbench.id))
            ctx.get(Workbench).notify(
              "success",
              await ctx.t("view.done", "{project} was read again. Files read: {count}", {
                project: under.replace(/^resource:\/\//, ""),
                count: done.documents,
              }),
              { user },
            );
        } catch (e) {
          object.data.status = failure(e);
        } finally {
          object.data.rereading = "";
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
