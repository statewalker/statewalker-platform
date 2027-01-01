// What a question's files are: data files, a database of several (`shop.database.json`), and a query
// kept in a file (`top.sql`), which asks the database of its folder. A database's file is JSON a
// person can read and change by hand: each table's name, the file it is of, and for an Excel file its
// tab and cells.

import { Access, type Ctx, childUri, plainUri } from "@statewalker/core.sdk";
import { MadeData } from "@statewalker/fragment.scripts/api";
import { FileContent } from "@statewalker/system.files/api";
import { MAX_TABLES } from "./api.js";
import { DATABASE, isDatabase, isDataFile, isQuery, madeName, nameIn } from "./engine/kinds.js";
import type { Wanted } from "./engine/sheets.js";
import { Refused } from "./refused.js";

/** A table of a database: its file as `<project>/<path>`, which stays right when the database's own
 * file moves. */
export interface Entry {
  file: string;
  tab?: string;
  cells?: string;
}
export type Entries = Record<string, Entry>;

export const CELLS = /^\$?[A-Za-z]{1,3}\$?\d+:\$?[A-Za-z]{1,3}\$?\d+$/;

/** `uri` as a database keeps it, and back. */
export const pathOf = (uri: string) => plainUri(uri.slice("resource://".length));
export function uriOf(path: string): string {
  const [root = "", ...rest] = path.replace(/^\/+/, "").split("/");
  return childUri(`resource://${root}`, rest.join("/"));
}

export const written = (tables: Entries) => `${JSON.stringify({ tables }, undefined, 2)}\n`;

/** The tables that the text of a database's file names; a text: why there are none. */
export function parsed(text: string): Entries | string {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return (e as Error).message;
  }
  const { tables } = (value ?? {}) as { tables?: unknown };
  if (!tables || typeof tables !== "object" || Array.isArray(tables)) return 'it has no "tables"';
  const found = Object.entries(tables as Record<string, Partial<Entry> | null>);
  if (found.length > MAX_TABLES) return `it has more than ${MAX_TABLES} tables`;
  const all: Entries = {};
  for (const [name, entry] of found) {
    const { file, tab, cells } = entry ?? {};
    if (typeof file !== "string" || file.split("/").includes(".."))
      return `"${name}" has no "file"`;
    if (tab !== undefined && typeof tab !== "string") return `the "tab" of "${name}" is no text`;
    if (cells !== undefined && !CELLS.test(cells)) return `the "cells" of "${name}" are none`;
    all[name] = { file, ...(tab !== undefined && { tab }), ...(cells && { cells }) };
  }
  return all;
}

export { Refused };

/** A file whose tables are asked. */
export interface Source {
  uri: string;
  /** The data file's: of a script, the one it makes. */
  name: string;
  /** For a script whose data it is: its project's folder, and its file there. */
  made?: { project: string; file: string };
  /** The tables wanted of it; every one when absent. */
  tables?: Wanted[];
}
export interface Sources {
  sources: Source[];
  /** The database they are of, and the query kept in a file. */
  database?: string;
  query?: string;
}

/** What may be read, of all there is. */
export type May = (uri: string) => boolean;
/** As the caller of `ctx`, or as `user`, for whom a view loads without their call. */
export function mayRead(ctx: Ctx, user?: string): May {
  const access = ctx.get(Access);
  if (user) {
    try {
      const of = access.ofMember?.(user);
      return of ? (uri) => of(uri) !== "hidden" : () => true;
    } catch {
      return () => false; // no member any more
    }
  }
  return (uri) => {
    try {
      access.assert(uri, "read", ctx);
      return true;
    } catch {
      return false;
    }
  };
}

/** The files of a database's tables, each with those that are of it. */
export const grouped = (tables: Entries): Source[] => {
  const files = new Map<string, Source>();
  for (const [name, { file, tab, cells }] of Object.entries(tables)) {
    const uri = uriOf(file);
    const at = files.get(uri) ?? { uri, name: nameIn(uri), tables: [] };
    files.set(uri, at);
    at.tables?.push({
      name,
      ...(tab !== undefined && { sheet: tab }),
      ...(cells && { range: cells }),
    });
  }
  return [...files.values()];
};

export async function textAt(ctx: Ctx, uri: string): Promise<string> {
  const text = await ctx.workspace.resource(uri).require(FileContent).text();
  if (text === undefined) throw new Refused("not-found", { file: nameIn(uri) });
  return text;
}
export async function entriesAt(ctx: Ctx, uri: string): Promise<Entries> {
  const tables = parsed(await textAt(ctx, uri));
  if (typeof tables === "string")
    throw new Refused("not-a-database", { file: nameIn(uri), reason: tables });
  return tables;
}

/** `source`, of a script that makes data where it is one. */
export async function sourceOf(ctx: Pick<Ctx, "workspace">, source: Source): Promise<Source> {
  const name = madeName(source.name);
  if (!name || !ctx.workspace.registry.has(MadeData.id)) return source;
  const its = await ctx.workspace.requireFor(MadeData, undefined).script(source.uri);
  return its ? { ...source, name, made: { project: its.project, file: its.file } } : source;
}

/** Whether the caller may have the data of `source`, a script's: an agent held to a part of its project
 * may not. */
export const mayHave = (ctx: Ctx, { made }: Source) =>
  !!made && ctx.get(MadeData).open(ctx, made.project);

/** Whether the file `other`, new or gone, may change what a query in the folder of `uri` asks. */
export function mayBeAsked(uri: string, other: string, database: boolean): boolean {
  const folder = uri.slice(0, uri.lastIndexOf("/") + 1);
  const name = nameIn(other);
  return (
    other.slice(0, other.lastIndexOf("/") + 1) === folder &&
    !name.startsWith(".") &&
    // data files count where there is no database
    (isDatabase(name) || (!database && isDataFile(madeName(name) ?? name)))
  );
}

/** The database that a query in the folder of `uri` asks: the first one there, by name, else the
 * folder's data files (`isDataFile`). */
async function besides(ctx: Ctx, uri: string, may: May): Promise<Sources> {
  const { files, path } = ctx.workspace.resource(uri).require(FileContent);
  const names: string[] = [];
  for await (const { name, kind } of files.list(path.slice(0, path.lastIndexOf("/")) || "/"))
    if (kind === "file" && !name.startsWith(".")) names.push(name);
  const folder = uri.slice(0, uri.lastIndexOf("/"));
  const its = names
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({ name, uri: childUri(folder, name) }))
    .filter((f) => may(f.uri));
  const database = its.find((f) => isDatabase(f.name));
  if (database) return sourcesOf(ctx, [database.uri], may);
  // a script's data, unless the file is there
  const made = its.filter((f) => {
    const name = madeName(f.name);
    return name && isDataFile(name) && !names.includes(name);
  });
  const scripts = await Promise.all(made.map((f) => sourceOf(ctx, f)));
  const data = [
    ...its.filter((f) => isDataFile(f.name)),
    ...scripts.filter((s) => mayHave(ctx, s)),
  ];
  return { sources: data.slice(0, MAX_TABLES) };
}

/** The files that `uris` ask. */
export async function sourcesOf(ctx: Ctx, uris: readonly string[], may: May): Promise<Sources> {
  const all: Sources = { sources: [] };
  const add = (more: Sources) => {
    // a file asked twice is read once, unless each names its own tables
    for (const one of more.sources)
      if (one.tables || !all.sources.some((s) => s.uri === one.uri && !s.tables))
        all.sources.push(one);
    if (more.database) all.database ??= more.database;
  };
  for (const uri of new Set(uris)) {
    const name = nameIn(uri);
    if (!may(uri)) throw new Refused("not-found", { file: name });
    if (isDatabase(name)) add({ sources: grouped(await entriesAt(ctx, uri)), database: uri });
    else if (isQuery(name)) {
      all.query ??= uri;
      add(await besides(ctx, uri, may));
    } else add({ sources: [{ uri, name }] });
  }
  // (those of a folder are known already)
  all.sources = await Promise.all(all.sources.map((s) => (s.made ? s : sourceOf(ctx, s))));
  return all;
}

/** A database's name for a file made in a folder, "shop.database.json"; free of what a path means. */
export const fileName = (name: string) =>
  `${
    name
      .replace(/[/\\\n\r]+/g, " ")
      .trim()
      .slice(0, 80) || "data"
  }${DATABASE}`;
