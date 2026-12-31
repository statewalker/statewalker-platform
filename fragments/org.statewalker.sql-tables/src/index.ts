// The SQL fragment's runtime half: its commands, which read the files as whoever asks and have the
// engine of the server part answer; "Query with SQL" on a file; the view, whose queries run in the
// page (client/).

import { adapter, command, defineFragment, fail, forward, Views, via } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import {
  COMMAND_ROWS,
  ID,
  ListTables,
  MAX_ANSWER,
  OpenSql,
  QuerySql,
  SECONDS,
  SqlEngine,
  StopQueries,
} from "./api.js";
import { onEngine, Refused, whose } from "./files.js";

/** `act`, what it refuses said as `token`'s error. */
async function refusing<T>(token: object, act: () => Promise<T>): Promise<T> {
  try {
    return await act();
  } catch (e) {
    if (e instanceof Refused)
      return fail(token as typeof QuerySql, e.code as "sql", e.data as never);
    throw e;
  }
}

export default defineFragment({
  id: ID,
  title: "SQL",
  requires: [L10n, Views],
  contributes: [
    adapter(SqlEngine, forward("open", "put", "tables", "query", "stop")),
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
  ],
});
void via;
void OpenSql;
