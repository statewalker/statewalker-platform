// The `sql` cells of a page (statewalker/statewalker-root#1230): which database each asks, what the
// page's module gives them for it (`_sql/sql.js` of the site), and which are asked when the site is
// built. A cell that says nothing asks `db`, the tables of its folder, unless the notebook has a `db`
// of its own.

import { hashOf } from "@statewalker/fragment.build/builder";
import type { CellDefinition } from "@statewalker/notebook-build";
import type { PageDatabase, PageSql, SavedQuery } from "./api.js";
import type { CodeCell } from "./document.js";
import { hrefOf, relativeTo, scriptPath } from "./names.js";

type Told = { line?: number; severity: "error" | "warning"; message: string };

export interface SqlCells {
  /** What the cell is compiled from, or why it is not. */
  cell(part: CodeCell): { value: string; database?: string } | { problem: string };
  /** The page's module before its cells: what `compiled` read of the site's tables. */
  script(compiled: readonly CellDefinition[]): string[];
  /** Whether the page has a client of its own names: not notebook-kit's. */
  gives(name: string): boolean;
  asks(): { live: boolean; saved: SavedQuery[] } | undefined;
  /** What a reader of the page will miss, by the line of its cell. */
  problems(): Told[];
}

/** The data files whose tables `query` names and the site has not. */
const missed = ({ files }: PageDatabase, query: string) =>
  files.filter(
    ({ name, tables, left }) =>
      left &&
      (tables ? tables.map((table) => table.name) : [name.replace(/\.[^.]+$/, "")]).some((table) =>
        query.toLowerCase().includes(table.toLowerCase()),
      ),
  );

const unread = (why: string) => `The database of this folder can't be read: ${why}`;

export function sqlCells(page: string, sql: PageSql | undefined): SqlCells {
  /** The queries asked when the site is built, by the files of their answers. */
  const saved = new Map<string, SavedQuery>();
  /** The databases that cells ask as the page runs, by the names the page has them by. */
  const asked = new Map<string, PageDatabase>();
  const queries: { database: PageDatabase; query: string; save: boolean; line?: number }[] = [];
  /** Whether `db` is the folder's tables, and `DuckDBClient` the site's: known once compiled. */
  let folder = false;
  let client = false;
  let ownDb = false;
  const all = sql?.databases ?? {};

  return {
    cell({ source, database: said, save, line }) {
      const own = said !== undefined && said !== "var:db" && !/\.database\.json$/i.test(said);
      if (!sql)
        return save
          ? { problem: "Its answer can't be saved: this application's sites have no SQL engine" }
          : { value: source, database: said };
      if (own)
        return save
          ? { problem: `Only a query of the project's tables is saved, not one of ${said}` }
          : { value: source, database: said };
      const name = said === undefined || said === "var:db" ? "" : said;
      const database: PageDatabase = all[name] ?? {
        key: "",
        files: [],
        ...(name && { problem: "it is not in the project" }),
      };
      if (name && database.problem) return { problem: `${name}: ${database.problem}` };
      // one that runs may ask a `db` of the notebook's own: `problems` says it once that is known
      if (save && database.problem) return { problem: unread(database.problem) };
      const query = { database, query: source, ...(line !== undefined && { line }) };
      if (save) {
        if (source.includes("${"))
          return {
            problem:
              "A saved answer is the same for every reader: its query can't have a value of the page in it",
          };
        const file = `${page}.${hashOf(`${database.key}\n${source}`).slice(0, 12)}.json`;
        queries.push({ ...query, save });
        if (!saved.has(file))
          saved.set(file, {
            out: file,
            query: source,
            key: database.key,
            ...(line !== undefined && { line }),
          });
        return {
          value: "saved",
          database: `var:saved$${[...saved.keys()].indexOf(file) + 1}`,
        };
      }
      queries.push({ ...query, save: false });
      if (!name) return { value: source };
      const known = [...asked].find(([, one]) => one === database)?.[0];
      const variable = known ?? `db$${asked.size + 1}`;
      asked.set(variable, database);
      return { value: source, database: `var:${variable}` };
    },

    script(compiled) {
      if (!sql) return [];
      const reads = new Set(compiled.flatMap((cell) => cell.inputs ?? []));
      const declares = (name: string) =>
        compiled.some((cell) => cell.output === name || cell.outputs?.includes(name));
      ownDb = declares("db");
      folder = reads.has("db") && !ownDb;
      client = reads.has("DuckDBClient") && !declares("DuckDBClient");
      const databases = new Map(asked);
      if (folder) databases.set("db", all[""] ?? { key: "", files: [] });
      if (!databases.size && !saved.size && !client) return [];
      const at = (path: string) => hrefOf(relativeTo(scriptPath(page), path));
      const builtin = (name: string, value: string) =>
        `main.builtin(${JSON.stringify(name)}, [], () => ${value});`;
      const names = [
        ...(databases.size ? ["database"] : []),
        ...(saved.size ? ["saved"] : []),
        ...(client ? ["clientOf"] : []),
      ];
      return [
        `import {${names.join(", ")}} from ${JSON.stringify(relativeTo(page, sql.code))};`,
        ...[...databases].map(([name, { files }]) => {
          const its = files.map(({ path, name, tables, left }) => ({
            name,
            ...(tables && { tables }),
            ...(left ? { problem: "it is not in this site" } : { at: at(path) }),
          }));
          return builtin(name, `database(${JSON.stringify(its)}, import.meta.url, sql)`);
        }),
        ...[...saved.keys()].map((file, i) =>
          builtin(`saved$${i + 1}`, `saved(${JSON.stringify(at(file))}, import.meta.url)`),
        ),
        ...(client ? [builtin("DuckDBClient", "clientOf(sql)")] : []),
      ];
    },

    gives: (name) => (name === "DuckDBClient" ? client : name === "db" && folder),
    asks() {
      const runs = folder || client || asked.size > 0;
      return runs || saved.size ? { live: runs, saved: [...saved.values()] } : undefined;
    },
    problems: () =>
      queries.flatMap(({ database, query, save, line }): Told[] => {
        const at = line !== undefined && { line };
        if (ownDb && !save && database === all[""]) return [];
        if (database.problem)
          return [{ ...at, severity: "error", message: unread(database.problem) }];
        return (
          missed(database, query)
            // the answer alone is in the site
            .filter(({ left }) => !save || left === "outside")
            .map(({ path, left }) => ({
              ...at,
              severity: "warning",
              message:
                left === "outside"
                  ? `${path} is of another project, and a site has its own project's files alone: copy it here`
                  : `${path} is left out of this site: save the query's answer (sql save), or take it out of "exclude"`,
            }))
        );
      }),
  };
}
