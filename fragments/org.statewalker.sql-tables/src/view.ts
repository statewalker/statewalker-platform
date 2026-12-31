// "Query with SQL": the action on a data file, the command behind it, and the view, one per member
// and file. The view names the file and says when it changed; its bytes go to the page, whose worker
// answers the queries (client/).

import { command, provide, type Resource, Views, viewType } from "@statewalker/core.sdk";
import { watchesOwn } from "@statewalker/core.sdk/a2ui";
import { FileActions, FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, OpenSql, SQL_PANEL, SQL_TYPE } from "./api.js";
import { kindOf, nameIn } from "./engine/kinds.js";
import { fileAt, refusing, whose } from "./files.js";
import { TEXTS, type TextKey } from "./texts.js";

export const openSql = command(OpenSql, (ctx, { file }) =>
  refusing(OpenSql, async () => {
    await fileAt(ctx, file);
    const user = whose(ctx);
    const surfaceId = await ctx.get(Views).open({
      id: `sql-${encodeURIComponent(user)}-${encodeURIComponent(file)}`,
      type: SQL_TYPE,
      params: { uri: file, ...(user ? { user } : {}) },
    });
    return { surfaceId };
  }),
);

export const sqlView = viewType({
  type: SQL_TYPE,
  icon: "database",
  data: ["title", "uri", "size", "rev", "labels"],
  async load({ data, params }, ctx) {
    const uri = String(params.uri);
    const { files, path } = ctx.workspace.resource(uri).require(FileContent);
    const stats = await files.stats(path);
    data.title = await ctx.t("view.title", TEXTS["view.title"], { name: nameIn(uri) });
    data.uri = uri;
    const { size = 0, lastModified = 0 } = stats?.kind === "file" ? stats : {};
    data.size = size;
    data.rev = `${size}-${lastModified}`;
    data.labels = Object.fromEntries(
      await Promise.all(
        (Object.keys(TEXTS) as TextKey[]).map(async (key) => [key, await ctx.t(key, TEXTS[key])]),
      ),
    );
  },
  watches: watchesOwn,
  components: () => [{ id: "root", component: SQL_PANEL }],
});

export const fileActions = provide(FileActions, {
  level: "workspace",
  create: (workspace: Resource["workspace"]) => ({
    async offer([uri, ...others]: readonly string[]) {
      const kind = uri && kindOf(nameIn(uri));
      if (!kind || kind === "xls" || others.length) return [];
      const t = await workspace.require(L10n).translator(ID);
      return [
        {
          title: t("action.query", "Query with SQL"),
          icon: "database",
          command: OpenSql.id,
          args: { file: uri },
        },
      ];
    },
  }),
});
