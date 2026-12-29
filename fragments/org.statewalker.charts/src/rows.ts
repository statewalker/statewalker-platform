// The rows of a file, as a chart takes them: a table's lines by the names of its first one, or a list
// of objects.

import { decodeText, parseCsv } from "@statewalker/system.files/csv";
import { MAX_COLUMNS, MAX_ROWS } from "./api.js";

export type Row = Record<string, unknown>;

const isRow = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);

/** Whether a chart is made of so many rows, with so many columns between them. */
export function tooLarge(rows: readonly Row[]): boolean {
  if (rows.length > MAX_ROWS) return true;
  const columns = new Set<string>();
  for (const row of rows) {
    for (const column of Object.keys(row)) columns.add(column);
    if (columns.size > MAX_COLUMNS) return true;
  }
  return false;
}

/** The rows `bytes` hold, by the file's name; undefined when they are none, and
 * "too-large" for a table that is, told before its rows are made. */
export function rowsOf(name: string, bytes: Uint8Array): Row[] | "too-large" | undefined {
  if (/\.json$/i.test(name)) {
    try {
      const read: unknown = JSON.parse(decodeText(bytes));
      return Array.isArray(read) && read.every(isRow) ? read : undefined;
    } catch {
      return;
    }
  }
  if (!/\.(csv|tsv)$/i.test(name)) return;
  const [head, ...all] = parseCsv(decodeText(bytes), /\.tsv$/i.test(name) ? "\t" : undefined);
  if (!head) return;
  const lines = all.filter((line) => line.some((value) => value.trim()));
  if (head.length > MAX_COLUMNS || lines.length > MAX_ROWS) return "too-large";
  // a column without a name, or with one that is taken, goes by its number
  const names: string[] = [];
  head.forEach((text, i) => {
    const given = text.trim();
    let name = given && !names.includes(given) ? given : `${i + 1}`;
    while (names.includes(name)) name += "'";
    names.push(name);
  });
  return lines.map((line) => Object.fromEntries(names.map((column, i) => [column, line[i] ?? ""])));
}
