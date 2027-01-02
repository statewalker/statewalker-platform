// What a cell of the grid shows: a value with the words behind it, or why there is none. What the
// document does not say, what did not pass the checks and what was not looked for are different things.

import type { Field, GridFile, Row, Tables, Value } from "../src/api.js";

/** A line of the grid: a row of a file, or the file alone where it has none. */
export interface Line {
  file: GridFile;
  /** The place of the row in its file; -1 when it has none. */
  row: number;
}
export const linesOf = (files: readonly GridFile[]): Line[] =>
  files.flatMap((file) =>
    file.rows.length ? file.rows.map((_, row) => ({ file, row })) : [{ file, row: -1 }],
  );

export type Cell =
  | {
      is: "value";
      /** Each value with the words it was copied from; one, but for a list. */
      values: { value: Value; quote?: string }[];
      /** What is doubtful about it. */
      why?: string;
    }
  | { is: "problem"; why: string }
  /** The document does not say it. */
  | { is: "empty" }
  | { is: "waiting" }
  | { is: "not opened" }
  /** The line has no row: the file's state says why. */
  | { is: "none" };

export function cellOf({ file, row }: Line, { name }: Field): Cell {
  const at = Math.max(0, row);
  const why = [
    ...new Set(
      file.problems
        .filter((p) => p.field === name && (p.row ?? 0) === at)
        .map(({ message }) => message),
    ),
  ].join("\n");
  const value = file.rows[row]?.[name] ?? null;
  if (value === null || (Array.isArray(value) && !value.length)) {
    if (why) return { is: "problem", why };
    const open = file.open[name];
    if (open) return { is: open };
    return { is: row < 0 ? "none" : "empty" };
  }
  const quotes = file.evidence
    .filter((e) => e.field === name && e.row === at)
    .map(({ quote }) => quote);
  const all = Array.isArray(value) ? value : [value];
  return {
    is: "value",
    values: all.map((one, i) => {
      // of a list, one for each of its values
      const quote = quotes.length === all.length ? quotes[i] : quotes[0];
      return { value: one, ...(quote === undefined ? {} : { quote }) };
    }),
    ...(why ? { why } : {}),
  };
}

/** What is wrong with a file, or a row of it, and with none of its columns alone. */
export const problemOf = ({ file, row }: Line, fields: readonly Field[]): string =>
  [
    ...new Set(
      file.problems
        .filter(
          (p) =>
            (p.row === undefined || p.row === Math.max(0, row)) &&
            !fields.some((f) => f.name === p.field),
        )
        .map(({ message }) => message),
    ),
  ].join("\n");

/** What `try` answers. */
export interface Tried {
  files: {
    uri: string;
    tables: Record<string, Row[]>;
    evidence: { table: string; row: number; field: string; quote: string }[];
    problems: { table: string; row?: number; field?: string; message: string }[];
  }[];
  tokens: number;
}

/** The files of a trial, as the grid shows them for a table. */
export const triedOf = ({ files }: Tried, table: string): GridFile[] =>
  files.map(({ uri, tables, evidence, problems }) => {
    const own = problems.filter((p) => p.table === table);
    return {
      uri,
      path: decodeURI(uri.replace(/^resource:\/\//, "")),
      state: own.length ? "partly" : "done",
      rows: tables[table] ?? [],
      evidence: evidence.filter((e) => e.table === table),
      problems: own,
      open: {},
    };
  });

/** The name of a column as a person types it, as the tables take it: "Contract value" is
 * `contract_value`. Empty when it has no Latin letter. */
export function nameFrom(typed: string): string {
  const name = typed
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("ß", "ss")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^[_0-9]+|_+$/g, "");
  return (/^[A-Za-z][A-Za-z0-9_]*$/.test(typed.trim()) ? typed.trim() : name.toLowerCase()).slice(
    0,
    63,
  );
}

/** Of what was proposed, the columns that the table has not. */
export function newColumns(proposed: Tables, of: Tables, table: string): Field[] {
  const own = of[table];
  const has = new Set(own?.fields.map((f) => f.name.toLowerCase()));
  return Object.values(proposed)
    .filter((t) => (t.each === undefined) === (own?.each === undefined))
    .flatMap((t) => t.fields)
    .filter(({ name }) => !has.has(name.toLowerCase()) && has.add(name.toLowerCase()));
}
