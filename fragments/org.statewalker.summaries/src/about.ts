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
import { ABOUT_TYPE, aboutView, Overview } from "./api.js";

type Told = ResultOf<typeof Overview>;

/** How many entries are shown at once, and how long they are together. */
const SHOWN = { limit: 50, size: 20_000 };

/** What a person has to know where a summary is missing. */
const noteOf = (ctx: Ctx, { state, uri, entries }: Told) => {
  if (state === "off")
    return ctx.t("about.off", "No summaries are made of these files. An owner turns them on.");
  if (state === "making") return ctx.t("about.making", "Its summary is being written.");
  if (uri === undefined && !entries.length)
    return ctx.t("about.none", "No project has summaries yet. An owner turns them on.");
  return "";
};

/** The fields of the view for what `uri` holds, as its member is told. */
export async function aboutFields(ctx: Ctx, uri?: string, limit = SHOWN.limit) {
  const told = await ctx.runtime.run(Overview, {
    ...(uri === undefined ? {} : { uri }),
    limit,
    size: SHOWN.size,
  });
  return {
    uri: uri ?? "",
    limit,
    name:
      uri === undefined
        ? await ctx.t("about.projects", "All projects")
        : decodeURIComponent(shownPath(uri)),
    summary: told.summary ?? "",
    note: await noteOf(ctx, told),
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
        summary: e.summary ?? (await ctx.t("about.without", "no summary")),
      })),
    ),
  };
}

/** Opens the list at `uri`, in the view its member has. */
export async function openAbout(ctx: Ctx, user: string, uri?: string): Promise<string> {
  const fields = await aboutFields(ctx, uri);
  const views = ctx.get(Views);
  const id = await views.open({ id: aboutView(user), type: ABOUT_TYPE, params: { user } });
  await views.update(id, { ...fields, status: "" });
  return id;
}

export const aboutType = viewType({
  type: ABOUT_TYPE,
  title: "What the Files Are About",
  icon: "scroll-text",
  data: [
    ...["uri", "limit", "name", "summary", "note", "up", "more", "entries"],
    "labels",
    "status",
  ],
  async load({ data }, ctx) {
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
      hint: await ctx.t(
        "about.hint",
        "A model wrote these summaries: they tell where to look. Read the file for what it says.",
      ),
    };
  },
  components: () => [
    column("root", [
      ...["up", "name", "summary", "note", "entries", "more", "status", "hint"],
      "doRefresh",
    ]),
    list("up", "upRow", "/up"),
    row("upRow", ["doUp"]),
    ...act("doUp", bind("/labels/up"), "up"),
    text("name", bind("/name"), "h4"),
    text("summary", bind("/summary")),
    text("note", bind("/note"), "caption"),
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
    text("hint", bind("/labels/hint"), "caption"),
    ...act("doRefresh", bind("/labels/refresh"), "refresh"),
  ],
  readerActions: ["open", "up", "more", "refresh"],
  actions: {
    async open({ object, input, ctx }) {
      const uri = String(input.uri);
      if (input.kind === "folder") return show(object.data, ctx, uri);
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
      await show(object.data, ctx, above);
    },
    async more({ object, ctx }) {
      await show(object.data, ctx, here(object.data), Number(object.data.limit) + SHOWN.limit);
    },
    async refresh({ object, ctx }) {
      await show(object.data, ctx, here(object.data), Number(object.data.limit));
    },
  },
});

const failure = (e: unknown) => String((e as Error)?.message ?? e);
const here = (data: Record<string, unknown>) => (data.uri ? String(data.uri) : undefined);

/** Shows what `uri` holds in the view; what it shows stays when that fails. */
async function show(data: Record<string, unknown>, ctx: Ctx, uri?: string, limit?: number) {
  try {
    Object.assign(data, await aboutFields(ctx, uri, limit), { status: "" });
  } catch (e) {
    data.status = failure(e);
  }
}
