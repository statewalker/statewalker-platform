// The tables that a notebook's `sql` cells ask (statewalker/statewalker-root#1230): those of the
// database in its folder (`shop.database.json`), else the data files there, as a query of the editor
// asks them (org.statewalker.sql-tables, which is there or not). The page reads the files as its
// reader looks at it, with DuckDB among the site's own files; a cell marked `save` is asked when the
// site is built, and the page has its answer alone.

import { pathIn } from "@statewalker/core.sdk";
import { PROBLEMS, type Problem, SOURCES } from "@statewalker/fragment.build/api";
import { reportProblems, writeBytes } from "@statewalker/fragment.build/builder";
import {
  MAX_TABLES,
  SITE_CODE,
  SITE_FILES,
  type SiteFile,
  type SiteTable,
  type SqlSitesApi,
} from "@statewalker/fragment.sql-tables/api";
import type { BuilderDef, TaskContext } from "@statewalker/webrun-builder";
import type { FilesApi } from "@statewalker/webrun-files";
import { ID, type PageDatabase, type SavedQuery } from "./api.js";
import { localPath } from "./names.js";

/** What a file of the project is to the queries of its folder. */
const DATA = "sql-data";
/** The tables of each folder that has any ("/", "notes/"), and of each database, by its path. */
export const DATABASES = "sql-databases";
/** The queries whose answers are saved, by the file of the site that holds each. */
export const SAVED = "sql-saved";
/** Which pages ask in SQL: `true` for one that needs the engine. */
export const ASKS = "sql-asks";
const ANSWERS = "sql-answers";
const ENGINE = "sql-engine";

/** Where a site has the engine. */
export const SQL_FOLDER = "_sql";
export const SQL_CODE = `${SQL_FOLDER}/${SITE_CODE}`;

/** A database of the project: its files by their paths in it; `outside`: one of another project,
 * which no site holds. */
type Database = {
  files: { path: string; name: string; tables?: SiteTable[]; outside?: true }[];
  /** Why there are none. */
  problem?: string;
};

const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1) || "/";
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The databases that the cells of a notebook name, `database=../data/shop.database.json`, by what
 * they say. */
const named = (path: string, text: string): Map<string, string> =>
  new Map(
    [...text.matchAll(/\bdatabase\s*=\s*(?:"([^"\n]+)"|'([^'\n]+)'|([^\s"'>]+))/g)].flatMap((m) => {
      const said = m[1] ?? m[2] ?? m[3] ?? "";
      const at = /\.database\.json$/i.test(said) ? localPath(path, said) : undefined;
      return at === undefined ? [] : [[said, at] as const];
    }),
  );

/** What the page of the notebook `path` may ask: "" is its folder's. */
export async function databasesOf(
  ctx: TaskContext,
  path: string,
  text: string,
  excluded: (path: string) => boolean,
): Promise<Record<string, PageDatabase>> {
  const all: Record<string, PageDatabase> = {};
  for (const [said, at] of new Map([["", folderOf(path)], ...named(path, text)])) {
    const found = (await ctx.get(DATABASES, at)) as Database | undefined;
    if (!found) {
      if (said) all[said] = { key: at, files: [], problem: "it is not in the project" };
      continue;
    }
    all[said] = {
      key: at,
      ...(found.problem && { problem: found.problem }),
      files: found.files.map(({ path, name, tables, outside }) => ({
        path,
        name,
        ...(tables && { tables }),
        ...(outside ? { left: "outside" } : excluded(path) ? { left: "excluded" } : {}),
      })),
    };
  }
  return all;
}

/** The project's databases, the answers saved in the site, and the engine that its pages load. */
export function sqlTasks(
  { files, output, project }: { files: FilesApi; output: FilesApi; project: { uri: string } },
  sql: SqlSitesApi,
  readText: (path: string) => Promise<string>,
): BuilderDef[] {
  const remove = (path: string) => output.remove(`/${path}`).catch(() => false);
  return [
    {
      id: "sql-data",
      inputs: [SOURCES],
      outputs: [DATA],
      async run(ctx) {
        const path = ctx.key;
        await ctx.get(SOURCES, path);
        const kind = sql.kind(nameOf(path));
        if (kind === "table") ctx.emit(DATA, path, true);
        if (kind !== "database") return;
        const tables = sql.tables(await readText(path));
        const its: Database =
          typeof tables === "string"
            ? { files: [], problem: tables }
            : {
                files: tables.map(({ uri, name, tables }) => {
                  const at = pathIn(project.uri, uri);
                  return {
                    path: at ?? uri,
                    name,
                    tables,
                    ...(at === undefined && { outside: true }),
                  };
                }),
              };
        ctx.emit(DATA, path, its);
      },
    },
    {
      id: "sql-databases",
      kind: "reduce",
      inputs: [DATA],
      outputs: [DATABASES],
      async run(ctx) {
        const folders = new Map<string, Database>();
        const rows = (await ctx.list(DATA)).sort((a, b) =>
          nameOf(a.key).localeCompare(nameOf(b.key)),
        );
        for (const { key, value } of rows) {
          if (value === true) continue;
          ctx.emit(DATABASES, key, value);
          // the first of a folder is its own
          if (!folders.has(folderOf(key))) folders.set(folderOf(key), value as Database);
        }
        const beside = new Map<string, Database>();
        for (const { key, value } of rows) {
          const folder = folderOf(key);
          if (value !== true || folders.has(folder)) continue;
          const its = beside.get(folder) ?? { files: [] };
          beside.set(folder, its);
          if (its.files.length < MAX_TABLES) its.files.push({ path: key, name: nameOf(key) });
        }
        for (const [folder, its] of [...folders, ...beside]) ctx.emit(DATABASES, folder, its);
      },
    },
    {
      id: "sql-answer",
      inputs: [SAVED],
      reads: [DATABASES, SOURCES],
      outputs: [ANSWERS, PROBLEMS],
      async run(ctx) {
        const out = ctx.key;
        const { path, line, query, key } = (await ctx.get(SAVED, out)) as SavedQuery & {
          path: string;
        };
        const database = (await ctx.get(DATABASES, key)) as Database | undefined;
        const asked: SiteFile[] = [];
        for (const { path, name, tables, outside } of database?.files ?? []) {
          // asked again when it changes
          const source = outside ? undefined : await ctx.get(SOURCES, path);
          const found = source === undefined ? undefined : await files.stats(`/${path}`);
          const stats = found && "size" in found ? found : undefined;
          asked.push({
            uri: `${project.uri}/${path}`,
            name,
            size: stats?.size ?? 0,
            date: stats?.lastModified ?? 0,
            ...(tables && { tables }),
            ...(stats && { read: () => files.read(`/${path}`) }),
          });
        }
        // one that fails leaves its last good answer, as a module does
        ctx.emit(ANSWERS, out, true);
        const problem: Omit<Problem, "message"> = {
          builder: ID,
          path,
          ...(line !== undefined && { line }),
          severity: "error",
        };
        try {
          const { columns, rows } = await sql.answer(asked, query);
          await writeBytes(output, out, JSON.stringify({ columns, rows }));
        } catch (e) {
          reportProblems(ctx, "sql-answer", [
            { ...problem, message: `Its answer is not saved. ${(e as Error).message}` },
          ]);
        }
      },
      async dispose(out) {
        await remove(out);
      },
    },
    {
      id: "sql-engine",
      kind: "reduce",
      inputs: [ASKS],
      outputs: [ENGINE],
      async run(ctx) {
        const asks = await ctx.list(ASKS);
        const wanted = new Set([
          ...(asks.length ? [SITE_CODE] : []),
          ...(asks.some(({ value }) => value === true) ? SITE_FILES : []),
        ]);
        for (const name of wanted) ctx.emit(ENGINE, name, true);
      },
    },
    {
      id: "sql-file",
      inputs: [ENGINE],
      outputs: ["sql-files", PROBLEMS],
      async run(ctx) {
        const bytes = await sql.file(ctx.key);
        if (bytes) await writeBytes(output, `${SQL_FOLDER}/${ctx.key}`, bytes);
        else
          reportProblems(ctx, "sql-file", [
            {
              builder: ID,
              path: `${SQL_FOLDER}/${ctx.key}`,
              severity: "error",
              message: "The application does not give this file: the site's pages can't ask in SQL",
            },
          ]);
        ctx.emit("sql-files", ctx.key, true);
      },
      async dispose(name) {
        await remove(`${SQL_FOLDER}/${name}`);
      },
    },
  ];
}
