// The SQL fragment's runtime half: its commands, which read the files as whoever asks and have the
// engine of the server part answer; "Query with SQL" on a file, whose view asks in the page (client/).

import { adapter, command, defineFragment, forward, provide, Views } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import {
  COMMAND_ROWS,
  ID,
  ListTables,
  MAX_ANSWER,
  QuerySql,
  SECONDS,
  SQL_PANEL,
  SqlEngine,
  StopQueries,
} from "./api.js";
import { onEngine, refusing, whose } from "./files.js";
import { sqlHelp } from "./help.js";
import { fileActions, openSql, sqlView } from "./view.js";

export default defineFragment({
  id: ID,
  title: "SQL",
  requires: [L10n, Views],
  contributes: [
    adapter(SqlEngine, forward("open", "put", "forget", "tables", "query", "stop")),
    command(QuerySql, (ctx, { files, sql, ranges, rows = 100, seconds = SECONDS }) =>
      refusing(QuerySql, () =>
        onEngine(ctx, files, ranges, seconds, (engine, key, owner) =>
          engine.query(key, owner, sql, {
            rows: Math.min(rows, COMMAND_ROWS),
            size: MAX_ANSWER,
            time: seconds * 1000,
          }),
        ),
      ),
    ),
    command(ListTables, (ctx, { files, ranges }) =>
      refusing(ListTables, () =>
        onEngine(ctx, files, ranges, SECONDS, (engine, key, owner) => engine.tables(key, owner)),
      ),
    ),
    command(StopQueries, async (ctx) => ({ stopped: await ctx.get(SqlEngine).stop(whose(ctx)) })),
    openSql,
    sqlView,
    fileActions,
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => sqlHelp }) }),
  ],
  client: { source: "../client/client.tsx", components: [SQL_PANEL] },
});
