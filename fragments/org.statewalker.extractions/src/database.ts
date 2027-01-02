// The rows in a SQL database of the project (statewalker/statewalker-root#1273). The database itself
// keeps what it has: which tables were made here, for which definition, and the fingerprint of each
// file's rows, written in one transaction with them. So whatever did not arrive is sent the next time,
// also to a database that was restored or replaced, and nothing is sent twice.

import type { ProjectDatabase, Statement } from "@statewalker/fragment.scripts/api";
import { hashOf } from "@statewalker/fragment.sites/checked";
import type { Row, Table, Tables } from "./api.js";
import { DIGITS, PRECISION } from "./definition.js";
import { type ReadFile, rowsOf, typeOf } from "./parquet.js";

/** Why a database does not take the rows: asking it again changes nothing. */
export class Unfit extends Error {}

const TABLES = `"_extraction_tables"`;
const FILES = `"_extraction_files"`;
/** The most letters of rows in one statement: a database takes no value of any length. */
const CHUNK = 400_000;

/** Whose tables they are: the path of a definition, and the store it is filled by. */
export interface Owner {
  definition: string;
  home: string;
}

type Dialect = ProjectDatabase["dialect"];
const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;
const say = (sql: TemplateStringsArray, ...values: unknown[]): Statement => ({ sql, values });
/** A statement with names in it, and its values where `?` stands. */
const named = (sql: string, ...values: unknown[]): Statement => ({ sql: sql.split("?"), values });

interface Col {
  name: string;
  type: string;
  /** The value at `i` of a row that is a JSON array. */
  from(i: number): string;
}

const TYPES = {
  sqlite: {
    text: "text",
    integer: "integer",
    decimal: "numeric",
    boolean: "boolean",
    date: "text",
    datetime: "text",
    json: "text",
  },
  postgres: {
    text: "text",
    integer: "bigint",
    decimal: "numeric",
    boolean: "boolean",
    date: "date",
    datetime: "timestamp",
    json: "jsonb",
  },
} as const;

function columnsOf(dialect: Dialect, { fields }: Table): Col[] {
  const column = (name: string, type: keyof (typeof TYPES)["sqlite"], digits?: number): Col => {
    const own = TYPES[dialect][type];
    return {
      name,
      type: dialect === "postgres" && digits !== undefined ? `${own}(${PRECISION},${digits})` : own,
      from: (i) =>
        dialect === "sqlite"
          ? `json_extract(value, '$[${i}]')`
          : type === "json"
            ? `nullif(value -> ${i}, 'null'::jsonb)`
            : `(value ->> ${i})::${own}`,
    };
  };
  return [
    ...fields.map((f) => {
      const type = typeOf(f);
      return column(f.name, type, type === "decimal" ? (f.digits ?? DIGITS) : undefined);
    }),
    column("_file", "text"),
    column("_row", "integer"),
  ];
}

/** What a database takes of a text: Postgres holds no zero letter. */
const clean = (_: string, value: unknown) =>
  typeof value === "string" ? value.replaceAll("\0", "") : value;

function inserts(dialect: Dialect, name: string, columns: Col[], rows: readonly unknown[][]) {
  const from =
    dialect === "sqlite" ? "json_each(?)" : "jsonb_array_elements(cast(? as jsonb)) as r(value)";
  const sql = `insert into ${quoted(name)} (${columns.map((c) => quoted(c.name)).join(", ")}) select ${columns
    .map((c, i) => c.from(i))
    .join(", ")} from ${from}`;
  const all: Statement[] = [];
  let some: string[] = [];
  let length = 0;
  const end = () => {
    if (some.length) all.push(named(sql, `[${some.join(",")}]`));
    some = [];
    length = 0;
  };
  for (const row of rows) {
    const text = JSON.stringify(row, clean);
    if (length + text.length > CHUNK) end();
    some.push(text);
    length += text.length;
  }
  end();
  return all;
}

/** Makes the tables of `definition` where they are not there as they should be. One that it does not
 * name any more goes; one that was not made for it is never touched. */
async function prepare(
  { dialect, transaction }: ProjectDatabase,
  { definition, home }: Owner,
  tables: readonly { name: string; columns: Col[] }[],
  gone: (definition: string) => Promise<boolean>,
): Promise<void> {
  const [, , registered = [], there = []] = await transaction([
    named(
      `create table if not exists ${TABLES} (name text primary key, definition text not null, home text not null, columns text not null)`,
    ),
    named(
      `create table if not exists ${FILES} (definition text not null, file text not null, print text not null, primary key (definition, file))`,
    ),
    named(`select name, definition, home, columns from ${TABLES}`),
    named(
      dialect === "sqlite"
        ? "select name from sqlite_master where type in ('table', 'view')"
        : "select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = current_schema()",
    ),
  ]);
  const known = new Map(registered.map((r) => [String(r.name).toLowerCase(), r]));
  const taken = new Set(there.map((r) => String(r.name).toLowerCase()));
  const anew: Statement[] = [];
  const drop = (name: string) => {
    anew.push(
      named(`drop table if exists ${quoted(name)}`),
      named(`delete from ${TABLES} where name = ?`, name),
    );
  };
  const wanted = new Set<string>();
  for (const { name, columns } of tables) {
    const key = name.toLowerCase();
    wanted.add(key);
    const own = known.get(key);
    // a definition that was moved or named anew goes on with its tables; that of another server, whose
    // files can't be seen from here, keeps them
    const other = own && own.definition !== definition ? String(own.definition) : undefined;
    if (other !== undefined && !(own?.home === home && (await gone(other))))
      throw new Unfit(`The table "${name}" of the database is filled by ${other}`);
    if (!own && taken.has(key))
      throw new Unfit(`The database has a table "${name}" that was not made from a definition`);
    const shape = JSON.stringify(columns.map((c) => [c.name, c.type]));
    if (!other && own?.columns === shape && own.name === name && taken.has(key)) continue;
    if (own) drop(String(own.name));
    if (other) anew.push(named(`delete from ${FILES} where definition = ?`, other));
    anew.push(
      named(
        `create table ${quoted(name)} (${columns.map((c) => `${quoted(c.name)} ${c.type}`).join(", ")})`,
      ),
      named(
        `create index ${quoted(`_extraction_${hashOf(name).slice(0, 16)}`)} on ${quoted(name)} ("_file")`,
      ),
      named(
        `insert into ${TABLES} (name, definition, home, columns) values (?, ?, ?, ?)`,
        name,
        definition,
        home,
        shape,
      ),
    );
  }
  for (const [key, { name, definition: its }] of known)
    if (its === definition && !wanted.has(key)) drop(String(name));
  // every file's rows go into the new ones
  if (anew.length)
    await transaction([...anew, named(`delete from ${FILES} where definition = ?`, definition)]);
}

/** Writes the rows of each file that the database has otherwise, one transaction a file, until there is
 * no time left (`over`). Answers how many files are left. */
export async function sendRows(
  database: ProjectDatabase,
  owner: Owner,
  given: Tables,
  files: readonly ReadFile[],
  { over, gone }: { over(): boolean; gone(definition: string): Promise<boolean> },
): Promise<number> {
  const { definition } = owner;
  const { dialect } = database;
  const tables = Object.entries(given).map(([name, table]) => ({
    name,
    table,
    columns: columnsOf(dialect, table),
  }));
  await prepare(database, owner, tables, gone);
  const [kept = []] = await database.transaction([
    say`select file, print from "_extraction_files" where definition = ${definition}`,
  ]);
  const prints = new Map(kept.map((r) => [String(r.file), String(r.print)]));
  const changed: { path: string; print?: string; rows: unknown[][][] }[] = [];
  for (const file of files) {
    const rows = tables.map(({ name, table }) =>
      rowsOf(table, file.kept.get(name) ?? []).map((row: Row, n) => [
        ...table.fields.map((f) => row[f.name] ?? null),
        file.path,
        n,
      ]),
    );
    const print = rows.some((r) => r.length) ? hashOf(JSON.stringify(rows)) : undefined;
    if (prints.get(file.path) !== print)
      changed.push({ path: file.path, ...(print && { print }), rows });
    prints.delete(file.path);
  }
  // files that are gone take their rows along
  for (const path of prints.keys()) changed.push({ path, rows: [] });
  let left = changed.length;
  for (const { path, print, rows } of changed) {
    if (over()) return left;
    await database.transaction([
      // first and last: where a database ran only some of them, the file is sent again
      say`delete from "_extraction_files" where definition = ${definition} and file = ${path}`,
      ...tables.map(({ name }) => named(`delete from ${quoted(name)} where "_file" = ?`, path)),
      ...tables.flatMap(({ name, columns }, i) => inserts(dialect, name, columns, rows[i] ?? [])),
      ...(print
        ? [
            say`insert into "_extraction_files" (definition, file, print) values (${definition}, ${path}, ${print})`,
          ]
        : []),
    ]);
    left--;
  }
  return left;
}
