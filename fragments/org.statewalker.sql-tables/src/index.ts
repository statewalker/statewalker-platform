// The SQL fragment's runtime half: its commands, which read the files as whoever asks and have the
// engine of the server part answer; "Query with SQL" on a file, whose view asks in the page (client/).

import {
  Access,
  adapter,
  command,
  defineFragment,
  forward,
  provide,
  Views,
} from "@statewalker/core.sdk";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import {
  COMMAND_ROWS,
  ID,
  ListTables,
  MAX_ANSWER,
  QuerySql,
  SaveAnswer,
  SECONDS,
  SQL_PANEL,
  SqlEngine,
  StopQueries,
} from "./api.js";
import { databases } from "./databases.js";
import { nameIn } from "./engine/kinds.js";
import { onEngine, questionOf, whose } from "./files.js";
import { sqlHelp } from "./help.js";
import { Refused, refusing } from "./refused.js";
import { sites } from "./sites.js";
import { databaseEditor, fileActions, openSql, sqlView } from "./view.js";

export default defineFragment({
  id: ID,
  title: "SQL",
  requires: [L10n, Views],
  // DuckDB as the files of a built site (scripts/site.ts)
  bindings: { shipped: true },
  contributes: [
    adapter(
      SqlEngine,
      forward("open", "put", "forget", "tables", "query", "save", "stop", "shipped"),
    ),
    sites,
    command(QuerySql, (ctx, { files, sql, params, ranges, rows = 100, seconds = SECONDS }) =>
      refusing(QuerySql, async () => {
        const asked = await questionOf(ctx, files, sql);
        return onEngine(ctx, asked.sources, ranges, seconds, (engine, key, owner) =>
          engine.query(
            key,
            owner,
            asked.sql,
            {
              rows: Math.min(rows, COMMAND_ROWS),
              size: MAX_ANSWER,
              time: seconds * 1000,
            },
            params,
          ),
        );
      }),
    ),
    command(ListTables, (ctx, { files, ranges }) =>
      refusing(ListTables, () =>
        onEngine(ctx, files, ranges, SECONDS, (engine, key, owner) => engine.tables(key, owner)),
      ),
    ),
    command(SaveAnswer, (ctx, { files, sql, ranges, to, replace, seconds = SECONDS }) =>
      refusing(SaveAnswer, async () => {
        const file = nameIn(to);
        const format = /\.(csv|parquet)$/i.exec(file)?.[1]?.toLowerCase() as "csv" | "parquet";
        if (!format) throw new Refused("not-saved-so", { file });
        ctx.get(Access).assert(to, "write", ctx);
        const target = ctx.workspace.resource(to).require(FileContent);
        const free = async () => {
          if (!replace && (await target.files.exists(target.path)))
            throw new Refused("exists", { file });
        };
        await free();
        const asked = await questionOf(ctx, files, sql);
        const { bytes } = await onEngine(
          ctx,
          asked.sources,
          ranges,
          seconds,
          (engine, key, owner) => engine.save(key, owner, asked.sql, format, seconds * 1000),
        );
        await free();
        await target.write(bytes);
        return { uri: to, size: bytes.length };
      }),
    ),
    command(StopQueries, async (ctx) => ({ stopped: await ctx.get(SqlEngine).stop(whose(ctx)) })),
    ...databases,
    openSql,
    sqlView,
    databaseEditor,
    fileActions,
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => sqlHelp }) }),
  ],
  client: { source: "../client/client.tsx", components: [SQL_PANEL] },
});
