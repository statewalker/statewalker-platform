// What other fragments ask of data files: a map its layers, for example. A question is a file: a data
// file, or a `.sql` file, which asks the database of its folder. It is the same for everybody who asks,
// so that its answer may be kept for all of them: whoever may not read each file it reads gets none.

import { Access, adapter, type Ctx, type Failed, failed } from "@statewalker/core.sdk";
import {
  MAX_SECONDS,
  SqlAnswers,
  type SqlAnswersApi,
  SqlEngine,
  type SqlEngineApi,
} from "./api.js";
import { isQuery, nameIn } from "./engine/kinds.js";
import { type Asked, askOver, fileThere } from "./files.js";
import { Refused } from "./refused.js";
import { type Source, type Sources, sourcesOf, textAt } from "./sources.js";
import { statementsOf } from "./statements.js";

/** Whether a table of this name may be one that `sql` is about: its name stands there. */
const names = (sql: string, table: string) =>
  sql.includes(table.toLowerCase().replaceAll('"', '""')) || sql.includes(table.toLowerCase());

/** The files of `sources` that `sql` can be about. Of an Excel file nobody knows the tables before it
 * is read. */
function about(sql: string, { sources }: Sources): Source[] {
  const text = sql.toLowerCase();
  return sources.flatMap((source) => {
    if (source.tables) {
      const tables = source.tables.filter(({ name }) => names(text, name));
      return tables.length ? [{ ...source, tables }] : [];
    }
    const table = source.name.replace(/\.\w+$/, "");
    return /\.xls[xm]$/i.test(source.name) || names(text, table) ? [source] : [];
  });
}

export const answers = adapter<SqlAnswersApi>(SqlAnswers, ({ workspace, caller }) => {
  // as the runtime: what is read is the same for whoever asks, who is checked for each file
  const ctx = {
    workspace,
    caller: undefined,
    get: (token: Parameters<Ctx["get"]>[0]) => workspace.requireFor(token, undefined),
  } as unknown as Ctx;
  const may = (file: string) => {
    if (caller) workspace.require(Access).assert(file, "read", { caller });
  };
  const mayAll = (files: readonly string[]) => {
    try {
      for (const file of files) may(file);
      return true;
    } catch {
      return false;
    }
  };

  async function asking(file: string, wanted?: string) {
    may(file);
    const all = await sourcesOf(ctx, [file], () => true).catch((e) => {
      // why the database beside it is none quotes it, and who asks may not read it
      if (e instanceof Refused && e.code === "not-a-database") throw new Refused(e.code);
      throw e;
    });
    const text = isQuery(nameIn(file)) ? await textAt(ctx, file) : undefined;
    const [statement, other] = text === undefined ? [] : statementsOf(text);
    if (text !== undefined && !statement) throw new Refused("no-query");
    if (other) throw new Refused("sql", { message: "It holds more than one query" });
    const sources = statement ? about(statement.sql, all) : all.sources;
    const reads = [
      ...new Set([file, ...(all.database ? [all.database] : []), ...sources.map(({ uri }) => uri)]),
    ];
    // which one is not said: who asks may not know that it is there
    if (!mayAll(reads)) throw new Refused("not-yours");
    for (const { made, uri } of sources)
      if (made) throw new Refused("not-made", { file: nameIn(uri), reason: "save it as a file" });
    const files = await Promise.all(sources.map((source) => fileThere(ctx, source, () => true)));
    const stamp = JSON.stringify([
      ...[statement?.sql, reads],
      files.map(({ uri, size, date, problem, tables }) => [uri, size, date, problem, tables]),
    ]);
    if (wanted !== undefined && wanted !== stamp) throw new Refused("changed");
    return { files, reads, stamp, statement };
  }
  const over = <T extends object>(
    files: readonly Asked[],
    seconds: number,
    ask: Parameters<typeof askOver<T>>[5],
  ) =>
    askOver<T>(
      workspace.requireFor(SqlEngine, undefined) as SqlEngineApi,
      "",
      files,
      undefined,
      seconds,
      ask,
    );
  async function refused<T>(work: () => Promise<T>): Promise<T | Failed<string, object>> {
    try {
      return await work();
    } catch (e) {
      if (e instanceof Refused) return failed(e.code, e.data);
      throw e;
    }
  }

  return {
    question: (file) =>
      refused(async () => {
        const { reads, stamp, statement } = await asking(file);
        const sql = statement?.sql;
        return {
          ...(sql !== undefined && { sql }),
          names: statement?.names ?? [],
          reads,
          stamp,
        };
      }),
    tables: (file, stamp) =>
      refused(async () => {
        const { files } = await asking(file, stamp);
        const { tables } = await over(files, MAX_SECONDS, (engine, key, owner) =>
          engine.tables(key, owner),
        );
        return tables;
      }),
    answer: (file, sql, { params, seconds = MAX_SECONDS, rows, size, stamp }) =>
      refused(async () => {
        const { files } = await asking(file, stamp);
        return over(files, seconds, (engine, key, owner) =>
          engine.query(key, owner, sql, { rows, size, time: seconds * 1000 }, params),
        );
      }),
  };
});
