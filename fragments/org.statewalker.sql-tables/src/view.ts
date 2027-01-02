// "Query with SQL": the action on a data file, a database of several or a query kept in a file, the
// command behind it, and the view, one per member and file. The view names the files and says when
// they changed; their bytes go to the page, whose worker answers the queries (client/).

import {
  type Ctx,
  childUri,
  command,
  provide,
  type Resource,
  Views,
  viewType,
} from "@statewalker/core.sdk";
import { Editor } from "@statewalker/core.sdk/a2ui";
import type { ViewRef } from "@statewalker/core.sdk/views";
import { DataMade } from "@statewalker/fragment.scripts/api";
import { FileActions, StatFile } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, MakeDatabase, OpenSql, SQL_PANEL, SQL_TYPE } from "./api.js";
import { SqlEditor } from "./editor.js";
import { DATABASE, isDatabase, isQuery, isTable, madeName, nameIn } from "./engine/kinds.js";
import { fileThere, whose } from "./files.js";
import { Refused, refusing } from "./refused.js";
import { mayRead, type Sources, sourceOf, sourcesOf } from "./sources.js";
import { labelsOf, TEXTS, type TextKey } from "./texts.js";

export const refOf = (uri: string, user: string): ViewRef => ({
  id: `sql-${encodeURIComponent(user)}-${encodeURIComponent(uri)}`,
  type: SQL_TYPE,
  params: { uri, ...(user ? { user } : {}) },
});
/** A database's view is the one its file opens in, the same for everyone; another's is a member's. */
export const showSql = (ctx: Ctx, uri: string) =>
  ctx.get(Views).open(refOf(uri, isDatabase(nameIn(uri)) ? "" : whose(ctx)));

/** A definition of an extraction stands for the tables filled from it, once they are there: the
 * database in the folder beside it (org.statewalker.extractions, statewalker-platform#1168). */
async function filledOf(ctx: Ctx, file: string): Promise<string> {
  const folder = /^(.*)\.extraction\.json$/.exec(file)?.[1];
  if (!folder) return file;
  const database = childUri(folder, `${nameIn(folder)}.database.json`);
  return (await ctx.runtime.run(StatFile, { uri: database })).exists ? database : file;
}

export const openSql = command(OpenSql, (ctx, { file: asked }) =>
  refusing(OpenSql, async () => {
    const file = await filledOf(ctx, asked);
    const may = mayRead(ctx);
    const { sources, database, query } = await sourcesOf(ctx, [file], may);
    if (!database && !query) for (const source of sources) await fileThere(ctx, source, may);
    return { surfaceId: await showSql(ctx, file) };
  }),
);

export const sqlView = viewType({
  type: SQL_TYPE,
  icon: "database",
  // a script's data is another one: the page asks for it again
  on: [DataMade],
  data: ["title", "uri", "sources", "database", "query", "rev", "problem", "labels"],
  async load({ data, params }, ctx) {
    const uri = String(params.uri);
    const user = params.user ? String(params.user) : undefined;
    const may = mayRead(ctx, user);
    let found: Sources = { sources: [] };
    data.problem = "";
    try {
      found = await sourcesOf(ctx, [uri], may);
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      data.problem =
        e.code === "not-a-database"
          ? await ctx.t("view.nodatabase", TEXTS["view.nodatabase"], e.data as { reason: string })
          : await ctx.t("view.unread", TEXTS["view.unread"]);
    }
    data.title = await ctx.t("view.title", TEXTS["view.title"], { name: nameIn(uri) });
    data.uri = uri;
    // where they are, and that something changed: a view loads as the runtime, and the page asks as
    // its member what they are like
    data.sources = found.sources;
    data.database = found.database ?? "";
    data.query = found.query ?? "";
    data.rev = Number(data.rev ?? 0) + 1;
    data.labels = await labelsOf(ctx, Object.keys(TEXTS) as TextKey[]);
  },
  watches: ({ params, data }, uri) =>
    uri === params.uri ||
    uri === data.database ||
    ((data.sources as Sources["sources"] | undefined) ?? []).some((s) => s.uri === uri),
  components: () => [{ id: "root", component: SQL_PANEL }],
});

/** A database's file opens as its tables. */
export const databaseEditor = provide(SqlEditor, {
  level: "resource",
  extensions: [DATABASE],
  title: "SQL",
  view: Editor,
  create: (resource: Resource) => ({ open: async () => refOf(resource.uri, "") }),
});

export const fileActions = provide(FileActions, {
  level: "workspace",
  create: (workspace: Resource["workspace"]) => ({
    async offer(uris: readonly string[]) {
      const [uri, ...others] = uris;
      if (!uri) return [];
      const names = uris.map(nameIn);
      const isData = async (at: string) => {
        const name = nameIn(at);
        if (isTable(name)) return true;
        return !!madeName(name) && !!(await sourceOf({ workspace }, { uri: at, name })).made;
      };
      const t = await workspace.require(L10n).translator(ID);
      if (others.length)
        return (await Promise.all(uris.map(isData))).every(Boolean)
          ? [
              {
                title: t("action.make", "New SQL Database from These Files"),
                icon: "database",
                group: "new" as const,
                command: MakeDatabase.id,
                args: { files: [...uris], open: true },
              },
            ]
          : [];
      const name = names[0] as string;
      if (!isDatabase(name) && !isQuery(name) && !(await isData(uri))) return [];
      return [
        {
          title: t("action.query", "Query with SQL"),
          icon: "database",
          group: "open" as const,
          command: OpenSql.id,
          args: { file: uri },
        },
      ];
    },
  }),
});
