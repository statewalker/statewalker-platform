// A project's data (statewalker/statewalker-root#1148): the SQLite tables and the blobs its scripts
// keep, in an instance of the server part that holds nothing else, so that no script's SQL reaches
// the runs and their logs. What is given together is applied whole or not at all.

import type { ServerContext } from "@statewalker/core.sdk";
import { writeBytes } from "@statewalker/fragment.build/builder";
import { type FilesApi, readFile } from "@statewalker/webrun-files";
import { type BlobInfo, MAX_BLOB, MAX_COUNTED, MAX_ROWS, type Rows, type Table } from "./api.js";
import { BLOB_TABLES, checked, isTaken } from "./statements.js";

type Ctx = Pick<ServerContext, "storage" | "files">;
export type Row = Record<string, unknown>;
/** A statement and its values (`?`). */
export type Statement = [sql: string, ...values: unknown[]];

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** A value as SQLite takes it. */
function bound(value: unknown): null | string | number | Uint8Array {
  if (value === undefined || value === null) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string" || typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value))
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (value instanceof Date) return value.toISOString();
  throw new Error("A value is a text, a number, a boolean, bytes, a date or null");
}

/** A row that crosses to another isolate: its bytes as a Uint8Array on every host. */
const plain = (row: Row): Row =>
  Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k, v instanceof ArrayBuffer ? new Uint8Array(v) : v]),
  );

const exec = (ctx: Ctx, sql: string, values: unknown[] = []) =>
  ctx.storage.sql
    .exec(sql, ...values.map(bound))
    .toArray()
    .map(plain);

/** Runs `texts` in order, all or none, and answers the rows of each: of its last statement when it
 * holds several, which take no values. */
export async function batch(ctx: Ctx, texts: Statement[]): Promise<Row[][]> {
  const all = texts.map(([sql, ...values]) => {
    const { statements } = checked(sql);
    if (!statements.length) throw new Error("There is no statement");
    if (statements.length > 1 && values.length)
      throw new Error("Values go with one statement: give several as a batch, each with its own");
    return { statements, values };
  });
  return ctx.storage.transaction(async () =>
    all.map(({ statements, values }) =>
      statements.reduce<Row[]>((_, sql) => exec(ctx, sql, values), []),
    ),
  );
}

/** The rows of a statement up to `MAX_ROWS`, and how many more it has, `MAX_COUNTED` at most: a host
 * may read every row of what it is given, so the limit is in the statement. */
function some(ctx: Ctx, sql: string, values: unknown[]) {
  // an EXPLAIN or a PRAGMA is no table to select from, and is short
  if (!checked(sql).selects) {
    const rows = exec(ctx, sql, values);
    return { rows: rows.slice(0, MAX_ROWS), more: Math.max(0, rows.length - MAX_ROWS) };
  }
  const of = (columns: string, most: number) => `select ${columns} from (\n${sql}\n) limit ${most}`;
  const rows = exec(ctx, of("*", MAX_ROWS), values);
  if (rows.length < MAX_ROWS) return { rows, more: 0 };
  const counted = `select count(*) as n from (${of("1", MAX_ROWS + MAX_COUNTED)})`;
  return { rows, more: Number(exec(ctx, counted, values)[0]?.n) - MAX_ROWS };
}

/** What a transaction that must leave nothing is ended with. */
class Undone extends Error {}

/** One statement that only reads; whatever it did is undone, so that it is sure. */
async function reading(ctx: Ctx, sql: string, values: unknown[]) {
  let read: ReturnType<typeof some> = { rows: [], more: 0 };
  await ctx.storage
    .transaction(async () => {
      read = some(ctx, sql, values);
      throw new Undone();
    })
    .catch((e) => {
      if (!(e instanceof Undone)) throw e;
    });
  return read;
}

/** A row as a person or an agent reads it: bytes by their length. */
const shown = (row: Row): Row =>
  Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k, v instanceof Uint8Array ? `<${v.length} bytes>` : v]),
  );

/** A statement that a person or an agent runs. `writes`: it may change the data. */
export async function query(
  ctx: Ctx,
  sql: string,
  values: unknown[],
  writes: boolean,
): Promise<Rows | "writes"> {
  const { statements, reads, recursive } = checked(sql);
  if (!writes && !reads) return "writes";
  if (statements.length !== 1 && !writes) throw new Error("One statement at a time");
  // nothing ends a statement, and the whole server waits for it
  if (recursive && !writes)
    throw new Error(
      "A recursive query may have no end: run it with the command that changes the data",
    );
  let read: ReturnType<typeof some>;
  if (writes) {
    const rows = (await batch(ctx, [[sql, ...values]]))[0] ?? [];
    read = { rows: rows.slice(0, MAX_ROWS), more: Math.max(0, rows.length - MAX_ROWS) };
  } else read = await reading(ctx, statements[0] as string, values);
  const { rows, more } = read;
  return {
    columns: Object.keys(rows[0] ?? {}),
    rows: rows.map(shown),
    more,
  };
}

interface Listed {
  name: string;
  type: "table" | "virtual";
}
/** The tables of the scripts: those of a virtual table (a full-text index) are its own. */
const listed = (ctx: Ctx): Listed[] =>
  (exec(ctx, "pragma table_list") as { schema: string; name: string; type: string }[])
    .filter(({ schema, name, type }) => {
      const own = schema === "main" && !isTaken(name) && !name.startsWith("sqlite_");
      return own && (type === "table" || type === "virtual");
    })
    .map(({ name, type }) => ({ name, type: type as Listed["type"] }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));

const columnsOf = (ctx: Ctx, table: string) =>
  exec(ctx, `pragma table_info(${quoted(table)})`).map((c) => String(c.name));

export const tables = (ctx: Ctx): Table[] =>
  listed(ctx).map(({ name }) => ({
    name,
    columns: columnsOf(ctx, name),
    rows: Number(exec(ctx, `select count(*) as n from ${quoted(name)}`)[0]?.n ?? 0),
  }));

// ---- the blobs -----------------------------------------------------------------------------------

const blobFiles = ({ files }: Ctx) => files({ backend: "sqlite", root: BLOB_TABLES });
/** A file's bytes; undefined for none. */
const readBytes = async (files: FilesApi, path: string) =>
  (await files.exists(path)) ? readFile(files, path) : undefined;

/** A key is any text: a file of one folder, by its name. */
const pathOf = (key: string) => {
  if (typeof key !== "string" || !key || key.length > 1024)
    throw new Error("A blob's key is a text of 1 to 1024 characters");
  // a name of dots alone is no file's
  return `/${encodeURIComponent(key).replaceAll(".", "%2E")}`;
};
const keyOf = (path: string) => decodeURIComponent(path.replace(/^\//, ""));

export async function blobs(ctx: Ctx, prefix = ""): Promise<BlobInfo[]> {
  const found: BlobInfo[] = [];
  for await (const info of (await blobFiles(ctx)).list("/")) {
    if (info.kind !== "file") continue;
    const key = keyOf(info.path);
    if (key.startsWith(prefix))
      found.push({ key, size: info.size ?? 0, at: info.lastModified ?? 0 });
  }
  return found.sort((a, b) => (a.key < b.key ? -1 : 1));
}

export async function getBlob(ctx: Ctx, key: string): Promise<Uint8Array | null> {
  return (await readBytes(await blobFiles(ctx), pathOf(key))) ?? null;
}

export async function putBlob(ctx: Ctx, key: string, bytes: Uint8Array): Promise<void> {
  const path = pathOf(key);
  if (bytes.length > MAX_BLOB)
    throw new Error(
      `A blob has at most ${MAX_BLOB / 1_000_000} MB: this one has ${bytes.length} bytes`,
    );
  await writeBytes(await blobFiles(ctx), path.slice(1), bytes);
}

export async function deleteBlob(ctx: Ctx, key: string): Promise<boolean> {
  return (await blobFiles(ctx)).remove(pathOf(key));
}

// ---- its place in the runtime's export ------------------------------------------------------------

type Cell = null | string | number | { base64: string };
export interface DataExport {
  tables: { sql: string; name: string; columns: string[]; rows: Cell[][] }[];
  /** Indexes, triggers and views: made after the rows are in. */
  others: string[];
  blobs: [key: string, base64: string][];
}

/** Everything the project's scripts keep, as JSON. */
export async function exported(
  ctx: Ctx,
  base64: (bytes: Uint8Array) => string,
  tablesOnly = false,
): Promise<DataExport> {
  const schema = exec(
    ctx,
    "select type, name, tbl_name, sql from sqlite_master where sql is not null order by rowid",
  ) as { type: string; name: string; tbl_name: string; sql: string }[];
  const own = new Map(listed(ctx).map((t) => [t.name, t]));
  const kept = tablesOnly ? [] : await blobs(ctx);
  const files = await blobFiles(ctx);
  const bytes: DataExport["blobs"] = [];
  for (const { key } of kept)
    bytes.push([key, base64((await readBytes(files, pathOf(key))) ?? new Uint8Array())]);
  return {
    tables: schema
      .filter(({ type, name }) => type === "table" && own.has(name))
      .map(({ name, sql }) => {
        const columns = columnsOf(ctx, name);
        const rows = exec(ctx, `select ${columns.map(quoted).join(", ")} from ${quoted(name)}`);
        return {
          name,
          sql,
          columns,
          rows: rows.map((row) =>
            columns.map((c) => {
              const v = row[c];
              return v instanceof Uint8Array ? { base64: base64(v) } : (v as Cell);
            }),
          ),
        };
      }),
    others: schema
      .filter(
        ({ type, name, tbl_name }) =>
          type !== "table" && (type === "view" ? !isTaken(name) : own.has(tbl_name)),
      )
      .map(({ sql }) => sql),
    blobs: bytes,
  };
}

/** Puts an export's tables and blobs into this instance, which has none yet. */
export async function imported(
  ctx: Ctx,
  data: DataExport,
  bytesOf: (base64: string) => Uint8Array,
): Promise<void> {
  // an export is a file someone may have written
  for (const sql of [...data.tables.map((t) => t.sql), ...data.others]) checked(sql);
  await ctx.storage.transaction(async () => {
    // a row may name one that comes later
    ctx.storage.sql.exec("pragma defer_foreign_keys = on");
    for (const { sql } of data.tables) exec(ctx, sql);
    for (const { name, columns, rows } of data.tables) {
      if (isTaken(name)) throw new Error(`"${name}" is a name of the platform's own`);
      const into = `insert into ${quoted(name)} (${columns.map(quoted).join(", ")}) values (${columns.map(() => "?").join(", ")})`;
      for (const row of rows)
        exec(
          ctx,
          into,
          row.map((v) => (v !== null && typeof v === "object" ? bytesOf(v.base64) : v)),
        );
    }
    for (const sql of data.others) exec(ctx, sql);
  });
  const files: FilesApi = await blobFiles(ctx);
  for (const [key, base64] of data.blobs)
    await writeBytes(files, pathOf(key).slice(1), bytesOf(base64));
}
