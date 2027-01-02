// The tables as Parquet files: each column has its type, also when it is empty or the table has no row,
// so that a query finds the columns it names. Written in plain JavaScript, on every host.

import { parquetWriteBuffer } from "hyparquet-writer/src/write.js";
import { type Field, ID, type Kept, type Row, type Table, type Value } from "./api.js";
import { DIGITS, PRECISION } from "./definition.js";

/** The name of the mark in a file, which tells it from one a person put there. It names the table too:
 * a copy, or one with another name, is a person's. */
const MARK = "made-by";
const markOf = (table: string) => `${ID} ${table};`;

type Type = "text" | "integer" | "decimal" | "boolean" | "date" | "datetime" | "json";
export interface Column {
  name: string;
  type: Type;
  digits?: number;
  /** It has a value in every row. */
  full?: boolean;
  data: unknown[];
}

const TYPES = {
  text: { type: "BYTE_ARRAY", converted_type: "UTF8" },
  json: { type: "BYTE_ARRAY", converted_type: "JSON" },
  integer: { type: "INT64" },
  boolean: { type: "BOOLEAN" },
  date: { type: "INT32", converted_type: "DATE" },
  // a time as the document tells it, in no zone
  datetime: {
    type: "INT64",
    logical_type: { type: "TIMESTAMP", isAdjustedToUTC: false, unit: "MICROS" },
  },
  decimal: {
    type: "FIXED_LEN_BYTE_ARRAY",
    type_length: 8,
    converted_type: "DECIMAL",
    precision: PRECISION,
  },
} as const;

/** A value as the writer takes it. */
function written(value: unknown, type: Type, digits = DIGITS): unknown {
  if (value === null || value === undefined) return null;
  if (type === "integer") return BigInt(value as number);
  if (type === "date") return new Date(`${value}T00:00:00Z`);
  if (type === "datetime") return new Date(`${value}Z`);
  // its digits, never through a number, which can't hold all of them
  if (type === "decimal") {
    const [, sign = "", whole = "0", part = ""] = /^(-?)(\d*)\.?(\d*)$/.exec(String(value)) ?? [];
    return BigInt(`${sign}${whole}${part.padEnd(digits, "0").slice(0, digits)}`);
  }
  return value;
}

/** `table` as the bytes of a Parquet file. */
export function parquetOf(table: string, columns: readonly Column[]): Uint8Array {
  const schema = [
    { name: "root", num_children: columns.length },
    ...columns.map(({ name, type, digits = DIGITS, full }) => ({
      name,
      ...TYPES[type],
      ...(type === "decimal" ? { scale: digits } : {}),
      repetition_type: full ? ("REQUIRED" as const) : ("OPTIONAL" as const),
    })),
  ];
  return new Uint8Array(
    parquetWriteBuffer({
      schema: schema as Parameters<typeof parquetWriteBuffer>[0]["schema"] & object,
      columnData: columns.map(({ name, type, digits, data }) => ({
        name,
        data: data.map((v) => written(v, type, digits)),
      })),
      kvMetadata: [{ key: MARK, value: markOf(table) }],
    }),
  );
}

/** Whether a Parquet file was made here, as this table. */
export function isOurs(bytes: Uint8Array, table: string): boolean {
  if (bytes.length < 12) return false;
  const size = new DataView(bytes.buffer, bytes.byteOffset + bytes.length - 8, 4).getUint32(
    0,
    true,
  );
  const footer = bytes.subarray(Math.max(0, bytes.length - 8 - size), bytes.length - 8);
  const text = new TextDecoder("latin1").decode(footer);
  return text.includes(MARK) && text.includes(markOf(table));
}

// ---- the tables of a definition ----------------------------------------------------------------------

/** What is known of one file, by table: the answers on its units. */
export interface ReadFile {
  /** `<project>/<path>` */
  path: string;
  state: string;
  problem?: string;
  /** By table, its units: one for a table with `each`, else one a field; none not answered. */
  kept: Map<string, Kept[]>;
  /** The text that gave the rows: an earlier one while the new one waits to be read. */
  text?: string;
  /** The answer on each unit of the plan, in their order. */
  answers?: readonly (Kept | null)[];
}

export const typeOf = (field: Field): Type =>
  field.list ? "json" : field.type === "choice" ? "text" : field.type;

/** The rows of a file in a table. One with no answer on any field has none. */
export function rowsOf({ each }: Table, kept: readonly Kept[]): Row[] {
  if (each !== undefined) return kept.flatMap((k) => k.rows);
  const answered = kept.filter((k) => k.rows.length);
  return answered.length ? [Object.assign({}, ...answered.map((k) => k.rows[0]))] : [];
}

/** A table of the definition: its fields, then the file and the row's number in it. */
export function tableOf(name: string, table: Table, files: readonly ReadFile[]): Column[] {
  const rows = files.flatMap((file) =>
    rowsOf(table, file.kept.get(name) ?? []).map((row, n) => ({ row, n, path: file.path })),
  );
  return [
    ...table.fields.map(
      (field): Column => ({
        name: field.name,
        type: typeOf(field),
        ...(field.digits === undefined ? {} : { digits: field.digits }),
        data: rows.map(({ row }) => (row[field.name] ?? null) as Value | Value[] | null),
      }),
    ),
    { name: "_file", type: "text", full: true, data: rows.map((r) => r.path) },
    { name: "_row", type: "integer", full: true, data: rows.map((r) => r.n) },
  ];
}

/** The words behind each value. `checked`: `quote`, the file holds them; `larger`, the larger model
 * gave the value or confirmed it too. */
export function evidenceOf(files: readonly ReadFile[]): Column[] {
  const all = files.flatMap((file) =>
    [...file.kept.values()]
      .flat()
      .flatMap((k) => k.evidence.map((e) => ({ ...e, path: file.path }))),
  );
  const text = (name: string, of: (e: (typeof all)[number]) => unknown, full = true): Column => ({
    name,
    type: "text",
    full,
    data: all.map(of),
  });
  return [
    text("table", (e) => e.table),
    text("_file", (e) => e.path),
    { name: "_row", type: "integer", full: true, data: all.map((e) => e.row) },
    text("field", (e) => e.field),
    text("quote", (e) => e.quote),
    text("section", (e) => e.section, false),
    { name: "page", type: "integer", data: all.map((e) => e.page) },
    text("checked", (e) => (e.confirmed || e.by === "larger" ? "larger" : "quote")),
  ];
}

/** Every file that the definition chooses, and how it stands. */
export function filesOf(files: readonly ReadFile[]): Column[] {
  const all = files.map((file) => {
    const kept = [...file.kept.values()].flat();
    return {
      ...file,
      model: [...new Set(kept.flatMap((k) => k.model.split(", ")))].filter(Boolean).join(", "),
      at: kept.length ? Math.max(...kept.map((k) => k.at)) : undefined,
      tokens: kept.length ? Math.round(kept.reduce((n, k) => n + k.tokens, 0)) : undefined,
    };
  });
  return [
    { name: "_file", type: "text", full: true, data: all.map((f) => f.path) },
    { name: "state", type: "text", full: true, data: all.map((f) => f.state) },
    { name: "problem", type: "text", data: all.map((f) => f.problem) },
    { name: "model", type: "text", data: all.map((f) => f.model || undefined) },
    {
      name: "read_at",
      type: "datetime",
      data: all.map((f) => f.at && new Date(f.at).toISOString().slice(0, -1)),
    },
    { name: "tokens", type: "integer", data: all.map((f) => f.tokens) },
  ];
}
