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
import { AgentPlugin } from "@statewalker/fragment.assistant/api";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { agentMay } from "@statewalker/system.workbench/undo";
import { answers } from "./answers.js";
import {
  COMMAND_ROWS,
  ID,
  ListTables,
  MAX_ANSWER,
  QuerySql,
  SaveAnswer,
  SECONDS,
  SQL_PANEL,
  SQL_RESULT,
  SqlEngine,
  StopQueries,
} from "./api.js";
import { databases } from "./databases.js";
import { nameIn } from "./engine/kinds.js";
import { onEngine, questionOf, whose } from "./files.js";
import { listDatabases } from "./find.js";
import { SKILL } from "./guide.js";
import { sqlHelp } from "./help.js";
import { viewsFollow } from "./moved.js";
import { Refused, refusing } from "./refused.js";
import { queryResult } from "./result.js";
import { sites } from "./sites.js";
import { TEXTS } from "./texts.js";
import { databaseEditor, fileActions, openSql, refOf, sqlView } from "./view.js";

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
    answers,
    command(QuerySql, (ctx, { files, sql, params, ranges, rows = 100, seconds = SECONDS }) =>
      refusing(QuerySql, async () => {
        const asked = await questionOf(ctx, files, sql);
        const answer = await onEngine(ctx, asked.sources, ranges, seconds, (engine, key, owner) =>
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
        return sql === undefined ? { ...answer, sql: asked.sql } : answer;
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
        if (replace && (await target.files.exists(target.path)))
          await agentMay(ctx, async () => ({
            title: await ctx.t("replace.title", TEXTS["replace.title"], { name: file }),
            message: await ctx.t("replace.message", TEXTS["replace.message"]),
            yes: await ctx.t("replace.ok", TEXTS["replace.ok"]),
          }));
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
    listDatabases,
    ...databases,
    viewsFollow("sql", refOf),
    openSql,
    sqlView,
    queryResult,
    databaseEditor,
    fileActions,
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => sqlHelp }) }),
    // where agents work: how they come to answer from data files
    provide(AgentPlugin, { level: "workspace", create: () => ({ name: "sql", skills: [SKILL] }) }),
  ],
  client: { source: "../client/client.tsx", components: [SQL_PANEL, SQL_RESULT] },
});
