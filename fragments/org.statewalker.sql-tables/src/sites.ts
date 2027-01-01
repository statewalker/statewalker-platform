// The same tables for the pages of a built site (org.statewalker.build-notebooks): what a page asks as
// its reader looks at it, with DuckDB among the site's own files, and what is asked once, when the
// site is built, and kept in it as an answer. Whose files they are is the builder's to know: it gives
// their content.

import { adapter } from "@statewalker/core.sdk";
import {
  MAX_SECONDS,
  QuerySql,
  SITE_ANSWER,
  SITE_ROWS,
  SqlEngine,
  type SqlEngineApi,
  SqlSites,
  type SqlSitesApi,
} from "./api.js";
import { isDatabase, isDataFile } from "./engine/kinds.js";
import { askOver } from "./files.js";
import { Refused } from "./refused.js";
import { grouped, parsed } from "./sources.js";

/** What a refusal says, in English, as the problems of a build are. */
function words({ code, data }: Refused): string {
  const errors = QuerySql.errors as Record<string, { description?: string }>;
  return (errors[code]?.description ?? code).replace(/\{(\w+)\}/g, (_, name) =>
    String(data[name] ?? ""),
  );
}

export const sites = adapter<SqlSitesApi>(SqlSites, ({ workspace }) => {
  // the runtime's own work, as a build is
  const engine = () => workspace.requireFor(SqlEngine, undefined) as SqlEngineApi;
  return {
    kind: (name) => (isDatabase(name) ? "database" : isDataFile(name) ? "table" : undefined),
    tables: (text) => {
      const tables = parsed(text);
      return typeof tables === "string"
        ? tables
        : grouped(tables).map((source) => ({ ...source, tables: source.tables ?? [] }));
    },
    answer: async (files, sql) => {
      try {
        // as an editor's query has it: a table that is not there, never an empty one
        const asked = files.map((f) => (f.read ? f : { ...f, problem: "not-found" }));
        const answer = await askOver(
          engine(),
          "",
          asked,
          undefined,
          MAX_SECONDS,
          (at, key, owner) =>
            at.query(key, owner, sql.replace(/[\s;]+$/, ""), {
              rows: SITE_ROWS,
              size: SITE_ANSWER,
              time: MAX_SECONDS * 1000,
            }),
        );
        if (answer.more)
          throw new Error(
            `The answer is too large to be saved in a site: at most ${SITE_ROWS} rows and ${SITE_ANSWER / 1e6} MB`,
          );
        return answer;
      } catch (e) {
        throw e instanceof Refused ? new Error(words(e)) : e;
      }
    },
    file: (name) => engine().shipped(name),
  };
});
