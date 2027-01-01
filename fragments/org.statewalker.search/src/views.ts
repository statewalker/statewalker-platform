// The search view, one per member (`params.user`): a query field (everywhere, or under a folder)
// and the blocks found, or the lines that a pattern matches, each opening its document in its editor. Its actions run the fragment's
// commands as their caller, so it shows only what that member may read; a failure shows as
// `status`. What a search reads and leaves out is not in its data, which an agent of the member may
// receive too: the page asks for it with commands, as the member (../client/client.tsx); `reread`
// tells it to ask again. Its tab's title and icon come with the view type; one component of the client half
// draws its data.

import {
  type Ctx,
  changeWhen,
  resultView,
  shownPath,
  typedUri,
  viewType,
} from "@statewalker/core.sdk";
import { FILES_FOUND, OpenResource } from "@statewalker/system.files/api";
import { FindThings, ProjectChosen, Workbench } from "@statewalker/system.workbench/api";
import { SearchIndex } from "./adapter.js";
import {
  FindSimilar,
  INDEXES_PANEL,
  INDEXES_TYPE,
  MAX_LINES,
  Reindex,
  SEARCH_HITS,
  SEARCH_LINES,
  SEARCH_PANEL,
  SEARCH_TYPE,
  Search,
  SearchPattern,
} from "./api.js";
import { folderInFront } from "./in-front.js";
import { addressOf } from "./names.js";

const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** Whether `user` only reads here (a viewer): their view leaves out what they may not do. */
const readsOnly = (ctx: Ctx, user: string) => {
  try {
    return !!user && ctx.runtime.member(user).level === "read";
  } catch {
    return false; // nobody's: the runtime's own view
  }
};

/** The search that runs in each search view: the answer of one that another has replaced is late. */
const running = new WeakMap<object, Map<string, object>>();
const runningIn = ({ workspace }: Ctx) => {
  const of = running.get(workspace) ?? new Map<string, object>();
  running.set(workspace, of);
  return of;
};

/** The texts of a list of what was found (`SEARCH_HITS`). */
const hitLabels = async (ctx: Ctx) => ({
  none: await ctx.t("view.none", "Nothing matches."),
  lines: await ctx.t("view.lines", "lines {start}–{end}"),
  page: await ctx.t("view.page", "page {page}"),
  slide: await ctx.t("view.slide", "slide {slide}"),
  rows: await ctx.t("view.rows", "{sheet}, rows {start}–{end}"),
  open: await ctx.t("view.open", "Open"),
  byWords: await ctx.t("view.byWords", "Words"),
  byParts: await ctx.t("view.byParts", "Parts"),
  byMeaning: await ctx.t("view.byMeaning", "Meaning"),
  summary: await ctx.t("view.summary", "Summary"),
});

/** The texts of a list of the lines found (`SEARCH_LINES`). */
const lineLabels = async (ctx: Ctx) => ({
  ...(await hitLabels(ctx)),
  line: await ctx.t("view.line", "line {line}"),
  mayBeMore: await ctx.t(
    "view.mayBeMore",
    "There may be more: make the pattern more exact, or search under a folder.",
  ),
});

/** The texts that say which files an index left out, and why. */
const leftOutLabels = async (ctx: Ctx) => ({
  unread: await ctx.t("view.unread", "Files not read: {count}"),
  more: await ctx.t("view.more", "and {count} more"),
  partial: await ctx.t(
    "view.partial",
    "This project has too many files: some are not read and not listed here.",
  ),
  kind: await ctx.t("view.kind", "holds no text"),
  scanned: await ctx.t("view.scanned", "its pages hold no text: scanned?"),
  recognizing: await ctx.t("view.recognizing", "its text is being recognized"),
  size: await ctx.t("view.size", "too large"),
  protected: await ctx.t("view.protected", "protected by a password"),
  unreadable: await ctx.t("view.unreadable", "its text can't be read here"),
  failed: await ctx.t("view.failed", "could not be put into an index"),
});

export const views = () => [
  // what a search answered, where a call shows it: in a chat, a page, a tab
  resultView(Search, {
    icon: "search",
    data: ["labels", "reader"],
    async load(object, ctx, { args }) {
      object.data.title = args.query;
      object.data.reader = readsOnly(ctx, String(object.params?.user ?? ""));
      object.data.labels = await hitLabels(ctx);
    },
    components: () => [{ id: "root", component: SEARCH_HITS }],
  }),
  resultView(FindSimilar, {
    icon: "search",
    data: ["labels", "reader"],
    async load(object, ctx, { args }) {
      const name = decodeURIComponent(args.uri?.split("/").pop() ?? "");
      object.data.title = args.text?.slice(0, 80) ?? name;
      object.data.reader = readsOnly(ctx, String(object.params?.user ?? ""));
      object.data.labels = await hitLabels(ctx);
    },
    components: () => [{ id: "root", component: SEARCH_HITS }],
  }),
  resultView(SearchPattern, {
    icon: "search",
    data: ["labels", "reader"],
    async load(object, ctx, { args }) {
      object.data.title = args.pattern;
      object.data.reader = readsOnly(ctx, String(object.params?.user ?? ""));
      object.data.labels = await lineLabels(ctx);
    },
    components: () => [{ id: "root", component: SEARCH_LINES }],
  }),
  viewType({
    type: SEARCH_TYPE,
    title: "Search",
    icon: "search",
    // with the explorer: a found document opens in the centre, the results stay in view
    place: [
      { beside: "system.explorer/explorer", side: "tab" },
      { zone: "side", width: 340 },
    ],
    on: [changeWhen(ProjectChosen, ({ user }, params) => user === (params.user ?? ""))],
    data: [
      "query",
      "under",
      "byPattern",
      "matchCase",
      "results",
      "lines",
      "things",
      "partial",
      "busy",
      "turn",
      "status",
      "reread",
      "rereading",
      "current",
      "reader",
      "labels",
    ],
    async load(object, ctx) {
      object.data.query ??= "";
      object.data.under ??= "";
      object.data.byPattern ??= false;
      object.data.matchCase ??= false;
      object.data.results ??= null;
      object.data.lines ??= null;
      object.data.things ??= [];
      object.data.partial ??= false;
      // a search that ended with its runtime is no longer running
      object.data.busy = runningIn(ctx).has(object.id);
      object.data.turn ??= "";
      object.data.status ??= "";
      object.data.reread ??= 0;
      object.data.rereading ??= "";
      const user = String(object.params?.user ?? "");
      object.data.reader = readsOnly(ctx, user);
      // where the file they look at is: the page offers to search that alone
      const current = ctx.workspace.registry.has(Workbench.id)
        ? await folderInFront(ctx.workspace, user)
        : undefined;
      object.data.current = current ? shownPath(current) : "";
      object.data.labels = {
        onlyIn: await ctx.t("view.onlyIn", "Only in the folder {project}"),
        query: await ctx.t("view.query", "Search the files"),
        under: await ctx.t("view.under", "In a folder, such as /notes/docs; everywhere when empty"),
        search: await ctx.t("view.search", "Search"),
        searching: await ctx.t("view.searching", "Searching…"),
        back: await ctx.t("view.back", "Back to “{query}”"),
        pattern: await ctx.t("view.pattern", "Pattern"),
        matchCase: await ctx.t("view.matchCase", "Match case"),
        patternQuery: await ctx.t("view.patternQuery", "What the lines look like: [0-9]+ March"),
        patternHint: await ctx.t(
          "view.patternHint",
          "Finds each line that looks so, as a regular expression says: [0-9] is any digit, .* anything, | means or. One + or * at the most, and no parentheses.",
        ),
        ...(await lineLabels(ctx)),
        noneUnder: await ctx.t("view.noneUnder", "Only {folder} was searched."),
        everywhere: await ctx.t("view.everywhere", "Search Everywhere"),
        noneHint: [
          ...((await ctx.get(SearchIndex).hasModel())
            ? []
            : [await ctx.t("view.wordsOnly", "Only the words themselves were searched for.")]),
          await ctx.t(
            "view.noneHint",
            "Try fewer or other words. Clear the field to see which files are not read.",
          ),
        ].join(" "),
        "ready.date": await ctx.t("view.ready.date", "A date"),
        "ready.amount": await ctx.t("view.ready.amount", "An amount of money"),
        "ready.email": await ctx.t("view.ready.email", "An e-mail address"),
        things: await ctx.t("view.things", "Chats, todos and more"),
        inFiles: await ctx.t("view.inFiles", "In the files"),
        empty: await ctx.t("view.empty", "Type words to find them in the files."),
        reading: await ctx.t("view.reading", "What search reads"),
        readingHint: await ctx.t(
          "view.readingHint",
          "Every file whose text this application can read. A file that changes is read again on its own.",
        ),
        read: await ctx.t("view.read", "Files read: {count}"),
        notYet: await ctx.t("view.notYet", "Not read yet: the first search reads it"),
        meaning: await ctx.t("view.meaning", "found by meaning: {count} of {total}"),
        checked: await ctx.t("view.checked", "checked {when}"),
        ...(await leftOutLabels(ctx)),
        again: await ctx.t("view.again", "Read again"),
      };
    },
    components: () => [{ id: "root", component: SEARCH_PANEL }],
    readerActions: ["search"],
    actions: {
      /** Empties the list at once, and fills it when the answer is there; `turn` tells the page that
       * asked that its search has begun. */
      async search({ object, input, ctx, flush }) {
        const query = String(input.query ?? "");
        const under = String(input.under ?? "").trim();
        const byPattern = input.byPattern === true;
        const matchCase = input.matchCase === true;
        object.data.query = query;
        object.data.byPattern = byPattern;
        object.data.matchCase = matchCase;
        object.data.turn = String(input.turn ?? crypto.randomUUID());
        object.data.results = null;
        object.data.lines = null;
        object.data.things = [];
        object.data.partial = false;
        object.data.status = "";
        object.data.busy = true;
        // their role may have changed since the view was loaded
        object.data.reader = readsOnly(ctx, String(object.params?.user ?? ""));
        const searches = runningIn(ctx);
        const mine = {};
        searches.set(object.id, mine);
        const late = () => searches.get(object.id) !== mine;
        try {
          await flush();
          const where = under ? { under: typedUri(under) } : {};
          if (byPattern) {
            const found = await ctx.runtime.run(SearchPattern, {
              pattern: query,
              ...where,
              ...(matchCase ? {} : { ignoreCase: true }),
              limit: MAX_LINES,
            });
            if (late()) return;
            object.data.lines = found.lines;
            object.data.partial = found.partial;
          } else {
            const [found, things] = await Promise.all([
              ctx.runtime.run(Search, { query, ...where, limit: 50 }),
              // what is no file is in no folder
              query.trim() && !under && ctx.workspace.registry.command(FindThings.id)
                ? ctx.runtime.run(FindThings, { query, without: [FILES_FOUND] })
                : { found: [] },
            ]);
            if (late()) return;
            object.data.things = things.found;
            object.data.results = found.results;
          }
          // only a folder they may search: the view never holds a URI hidden from its member
          object.data.under = under;
        } catch (e) {
          if (!late()) object.data.status = failure(e);
        } finally {
          if (!late()) {
            searches.delete(object.id);
            object.data.busy = false;
          }
        }
      },
      /** Reads every file of a project again, and says so to who asked. */
      async read({ object, input, ctx, flush }) {
        const under = addressOf(String(input.project ?? ""));
        object.data.rereading = under;
        await flush();
        try {
          await ctx.runtime.run(Reindex, { under, force: true });
          object.data.reread = Date.now();
          object.data.status = "";
          const user = ctx.runtime.principal().user;
          // The project and how many files it has are not named: an agent of the member, who may be
          // kept out of some of them, can receive the member's notifications.
          if (user && ctx.workspace.registry.has(Workbench.id))
            ctx
              .get(Workbench)
              .notify("success", await ctx.t("view.done", "The files were read again."), { user });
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
  // the indexes and their choices: the page asks for them, and changes them, with commands as its
  // member; the view's data holds only its texts
  viewType({
    type: INDEXES_TYPE,
    title: "Indexes",
    icon: "file-search",
    place: [
      { beside: SEARCH_TYPE, side: "tab" },
      { beside: "system.explorer/explorer", side: "tab" },
      { zone: "side", width: 340 },
    ],
    data: ["reader", "labels"],
    async load(object, ctx) {
      object.data.reader = readsOnly(ctx, String(object.params?.user ?? ""));
      object.data.labels = {
        hint: await ctx.t(
          "indexes.hint",
          "An index is what a search looks in. It follows the files on its own; here you choose what it is made of.",
        ),
        none: await ctx.t("indexes.none", "There are no projects here."),
        on: await ctx.t("indexes.on", "Index"),
        off: await ctx.t("indexes.off", "No index: a search does not look here."),
        files: await ctx.t("indexes.files", "Files: {count} · sections: {blocks}"),
        checked: await ctx.t("view.checked", "checked {when}"),
        waiting: await ctx.t("indexes.waiting", "Not filled yet"),
        working: await ctx.t("indexes.working", "Updating…"),
        words: await ctx.t("indexes.words", "Words"),
        always: await ctx.t("indexes.always", "always"),
        meaning: await ctx.t("indexes.meaning", "Meaning"),
        parts: await ctx.t("indexes.parts", "Parts of words"),
        progress: await ctx.t("indexes.progress", "{count} of {total} files"),
        noModel: await ctx.t("indexes.noModel", "this application has no model for it"),
        all: await ctx.t("indexes.all", "Takes every file with a text"),
        only: await ctx.t("indexes.only", "Takes only: {list}"),
        without: await ctx.t("indexes.without", "leaves out: {list}"),
        choose: await ctx.t("indexes.choose", "Choose files"),
        extensions: await ctx.t("indexes.extensions", "Only these extensions (md, pdf)"),
        exclude: await ctx.t("indexes.exclude", "Not these folders (drafts, old/2019)"),
        save: await ctx.t("indexes.save", "Save"),
        refresh: await ctx.t("indexes.refresh", "Update now"),
        notProject: await ctx.t(
          "indexes.notProject",
          "These files belong to no project: the application's settings decide.",
        ),
        ...(await leftOutLabels(ctx)),
      };
    },
    components: () => [{ id: "root", component: INDEXES_PANEL }],
  }),
];
