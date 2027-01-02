// The list of what the files are about, one per member (`params.user`): a folder's own summary, then
// its folders and files with theirs. A folder opens in the same view, a file in its editor. What it
// shows is what `Overview` answered its member: the view itself is loaded as the runtime, which may
// see more.

import {
  type Ctx,
  parentUri,
  plainUri,
  type ResultOf,
  shownPath,
  Views,
  viewType,
} from "@statewalker/core.sdk";
import { act, bind, column, list, row, text } from "@statewalker/core.sdk/a2ui";
import { OpenResource } from "@statewalker/system.files/api";
import { ABOUT_TYPE, aboutView, type Overview, ShowSummaries, SummariesChanged } from "./api.js";
import { memberAsks, overview } from "./overview.js";

type Told = ResultOf<typeof Overview>;

/** How many entries are shown at once, and how long they are together. */
const SHOWN = { limit: 50, size: 20_000 };

/** What a person has to know where a summary is missing. */
const noteOf = (ctx: Ctx, { state, uri, entries }: Told, owner: boolean) => {
  if (state === "off" && owner)
    return ctx.t("about.off.owner", "No summaries are made of these files. You can turn them on.");
  if (state === "off")
    return ctx.t("about.off", "No summaries are made of these files. An owner turns them on.");
  if (state === "making") return ctx.t("about.making", "Its summary is being written.");
  if (uri === undefined && !entries.length && owner)
    return ctx.t("about.none.owner", "No project has summaries yet. You can turn them on.");
  if (uri === undefined && !entries.length)
    return ctx.t("about.none", "No project has summaries yet. An owner turns them on.");
  return "";
};

/** The fields of the view for what `uri` holds, as its member is told. */
async function aboutFields(ctx: Ctx, user: string, uri?: string, limit = SHOWN.limit) {
  const told: Told = await overview(
    ctx,
    { ...(uri === undefined ? {} : { uri }), limit, size: SHOWN.size },
    memberAsks(ctx, user),
  );
  const off = told.state === "off" || (uri === undefined && !told.entries.length);
  const owner = owns(ctx, user);
  return {
    uri: uri ?? "",
    limit,
    name:
      uri === undefined
        ? await ctx.t("about.projects", "All projects")
        : decodeURIComponent(shownPath(uri)),
    summary: told.summary ?? "",
    note: await noteOf(ctx, told, owner),
    turns: off && owner ? [{}] : [],
    hint: off
      ? ""
      : await ctx.t(
          "about.hint",
          "A model wrote these summaries: they tell where to look. Read the file for what it says.",
        ),
    up: uri === undefined ? [] : [{}],
    more: told.more ? [{}] : [],
    entries: await Promise.all(
      told.entries.map(async (e) => ({
        uri: e.uri,
        kind: e.kind,
        name: e.path,
        files:
          e.files === undefined
            ? ""
            : await ctx.t("view.files", "Files with text: {count}", { count: e.files }),
        summary:
          e.summary ??
          // one that holds little has none of its own
          (e.kind === "folder"
            ? await ctx.t("about.inside", "Its files have summaries of their own.")
            : await ctx.t("about.without", "no summary")),
      })),
    ),
  };
}

/** Whether `user` is an owner now; the runtime's own view is for nobody. */
function owns(ctx: Ctx, user: string): boolean {
  try {
    return !!user && ctx.runtime.member(user).level === "admin";
  } catch {
    return false;
  }
}

/** Opens the list at `uri`, in the view its member has. */
export async function openAbout(ctx: Ctx, user: string, uri?: string): Promise<string> {
  const fields = await aboutFields(ctx, user, uri);
  const views = ctx.get(Views);
  const id = await views.open({ id: aboutView(user), type: ABOUT_TYPE, params: { user } });
  await views.update(id, { ...fields, status: "" });
  return id;
}

export const aboutType = viewType({
  type: ABOUT_TYPE,
  title: "What the Files Are About",
  icon: "scroll-text",
  on: [SummariesChanged],
  data: [
    ...["uri", "limit", "name", "summary", "note", "turns", "up", "more", "entries", "hint"],
    "labels",
    "status",
  ],
  async load({ data, params }, ctx) {
    // shown before: as it stands now, to its member
    if (data.name)
      await show(data, ctx, String(params?.user ?? ""), here(data), Number(data.limit));
    data.turns ??= [];
    data.hint ??= "";
    data.uri ??= "";
    data.limit ??= SHOWN.limit;
    data.name ??= "";
    data.summary ??= "";
    data.note ??= "";
    data.up ??= [];
    data.more ??= [];
    data.entries ??= [];
    data.status ??= "";
    data.labels = {
      up: await ctx.t("about.up", "Up"),
      more: await ctx.t("about.more", "Show more"),
      refresh: await ctx.t("view.refresh", "Refresh"),
      turn: await ctx.t("about.turn", "Turn On Summaries…"),
    };
  },
  components: () => [
    column("root", [
      ...["up", "name", "summary", "note", "turns", "entries", "more", "status", "hint"],
      "doRefresh",
    ]),
    list("up", "upRow", "/up"),
    row("upRow", ["doUp"]),
    ...act("doUp", bind("/labels/up"), "up"),
    text("name", bind("/name"), "h4"),
    text("summary", bind("/summary")),
    text("note", bind("/note"), "caption"),
    list("turns", "turnRow", "/turns"),
    row("turnRow", ["doTurn"]),
    ...act("doTurn", bind("/labels/turn"), "turn", {}, "primary"),
    list("entries", "entry", "/entries"),
    column("entry", ["entryHead", "entrySummary"]),
    row("entryHead", ["entryName", "entryFiles"]),
    ...act(
      "entryName",
      bind("name"),
      "open",
      { uri: bind("uri"), kind: bind("kind") },
      "borderless",
    ),
    text("entryFiles", bind("files"), "caption"),
    text("entrySummary", bind("summary"), "caption"),
    list("more", "moreRow", "/more"),
    row("moreRow", ["doMore"]),
    ...act("doMore", bind("/labels/more"), "more"),
    text("status", bind("/status"), "caption"),
    text("hint", bind("/hint"), "caption"),
    ...act("doRefresh", bind("/labels/refresh"), "refresh"),
  ],
  readerActions: ["open", "up", "more", "refresh"],
  actions: {
    async open({ object, input, ctx }) {
      const uri = String(input.uri);
      if (input.kind === "folder") return show(object.data, ctx, whoseView(object), uri);
      try {
        await ctx.runtime.run(OpenResource, { uri });
        object.data.status = "";
      } catch (e) {
        object.data.status = failure(e);
      }
    },
    /** The folder above; above a project, the projects. */
    async up({ object, ctx }) {
      const at = plainUri(String(object.data.uri)).replace(/\/+$/, "");
      const above = at.slice("resource://".length).includes("/") ? parentUri(at) : undefined;
      await show(object.data, ctx, whoseView(object), above);
    },
    async more({ object, ctx }) {
      const limit = Number(object.data.limit) + SHOWN.limit;
      await show(object.data, ctx, whoseView(object), here(object.data), limit);
    },
    /** The view is loaded again after each action. */
    async refresh({ object }) {
      object.data.status = "";
    },
    /** Where an owner turns them on, having seen what they take. */
    async turn({ object, ctx }) {
      const r = await ctx.command(ShowSummaries).settle({});
      object.data.status = "value" in r ? "" : r.error.message;
    },
  },
});

const failure = (e: unknown) => String((e as Error)?.message ?? e);
const whoseView = (view: { params?: unknown }) =>
  String((view.params as { user?: string } | undefined)?.user ?? "");
const here = (data: Record<string, unknown>) => (data.uri ? String(data.uri) : undefined);

/** Shows what `uri` holds in the view; what it shows stays when that fails. */
async function show(
  data: Record<string, unknown>,
  ctx: Ctx,
  user: string,
  uri?: string,
  limit?: number,
) {
  try {
    Object.assign(data, await aboutFields(ctx, user, uri, limit), { status: "" });
  } catch (e) {
    data.status = failure(e);
  }
}
