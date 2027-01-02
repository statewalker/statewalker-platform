// "Show as a Page" on a `.sql` file, and the view it opens, one per member and file: what they choose
// is their own. The view names the page's files and says when they changed; the queries run in the
// page's engine (client/).

import {
  Access,
  type Ctx,
  command,
  fail,
  nameOf,
  Projects,
  provide,
  type Resource,
  Views,
  viewType,
} from "@statewalker/core.sdk";
import type { ViewRef } from "@statewalker/core.sdk/views";
import { DataMade } from "@statewalker/fragment.scripts/api";
import { viewsFollow } from "@statewalker/fragment.sql-tables/moved";
import {
  mayBeAsked,
  mayRead,
  Refused,
  type Source,
  type Sources,
  sourcesOf,
} from "@statewalker/fragment.sql-tables/sources";
import { FileActions, FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, OpenPage, PAGE_TYPE, SQL_PAGE } from "./api.js";
import { TEXTS, type TextKey } from "./texts.js";

export const isPage = (uri: string) => /\.sql$/i.test(uri);

const whose = (ctx: Ctx) =>
  ctx.caller ? (ctx.runtime.principal({ caller: ctx.caller }).user ?? "") : "";

/** Whether `user` may write in `project`; the command that runs the action asks again. */
function mayWrite(ctx: Ctx, project: string, user: string): boolean {
  const access = ctx.get(Access);
  if (!user) return true;
  try {
    const level = access.ofMember?.(user)?.(project);
    return level === "write" || level === "admin";
  } catch {
    return false; // no member any more
  }
}

export const labelsIn = async (ctx: Ctx) =>
  Object.fromEntries(
    await Promise.all(
      (Object.keys(TEXTS) as TextKey[]).map(async (key) => [key, await ctx.t(key, TEXTS[key])]),
    ),
  ) as Record<TextKey, string>;

const refOf = (uri: string, user: string): ViewRef => ({
  id: `sqlpage-${encodeURIComponent(user)}-${encodeURIComponent(uri)}`,
  type: PAGE_TYPE,
  params: { uri, user },
});
/** A page follows its file when that is moved. */
export const pagesFollow = viewsFollow("sqlpage", refOf);

export const openPage = command(OpenPage, async (ctx, { file }) => {
  if (!isPage(file)) return fail(OpenPage, "not-a-page", { file: nameOf(file) });
  const found =
    mayRead(ctx)(file) && (await ctx.workspace.resource(file).require(FileContent).text());
  if (typeof found !== "string") return fail(OpenPage, "not-found", { file: nameOf(file) });
  return { surfaceId: await ctx.get(Views).open(refOf(file, whose(ctx))) };
});

export const pageView = viewType({
  type: PAGE_TYPE,
  icon: "chart-column",
  // the data of a script is another one: the page asks for it again
  on: [DataMade],
  data: ["title", "uri", "sources", "database", "rev", "problem", "labels", "project", "writes"],
  async load({ data, params }, ctx) {
    const uri = String(params.uri);
    let found: Sources = { sources: [] };
    data.problem = "";
    try {
      found = await sourcesOf(ctx, [uri], mayRead(ctx, String(params.user)));
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      data.problem =
        e.code === "not-a-database"
          ? await ctx.t("view.nodatabase", TEXTS["view.nodatabase"], e.data as { reason: string })
          : await ctx.t("view.unread", TEXTS["view.unread"]);
    }
    data.title = nameOf(uri).replace(/\.sql$/i, "");
    data.uri = uri;
    data.sources = found.sources;
    // its forms run actions of its project, for who may write there
    const project = (await ctx.get(Projects).of(uri))?.uri ?? "";
    data.project = project;
    data.writes = !!project && mayWrite(ctx, project, String(params.user));
    data.database = found.database ?? "";
    // something changed: the page asks what, as its member
    data.rev = Number(data.rev ?? 0) + 1;
    data.labels = await labelsIn(ctx);
  },
  watches: ({ params, data }, uri) =>
    uri === params.uri ||
    uri === data.database ||
    mayBeAsked(String(params.uri), uri, !!data.database) ||
    ((data.sources as Source[] | undefined) ?? []).some((s) => s.uri === uri),
  components: () => [{ id: "root", component: SQL_PAGE }],
});

export const pageAction = provide(FileActions, {
  level: "workspace",
  create: (workspace: Resource["workspace"]) => ({
    async offer(uris: readonly string[]) {
      const [uri, ...others] = uris;
      if (!uri || others.length || !isPage(uri)) return [];
      const t = await workspace.require(L10n).translator(ID);
      return [
        {
          title: t("action.page", "Show as a Page"),
          icon: "chart-column",
          group: "open" as const,
          command: OpenPage.id,
          args: { file: uri },
        },
      ];
    },
  }),
});
