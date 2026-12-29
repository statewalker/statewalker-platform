// The rows of a file, as a chart takes them: a table's lines by the names of its first one, or a list
// of objects.

import { decodeText, parseCsv } from "@statewalker/system.files/csv";

export type Row = Record<string, unknown>;

const isRow = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);

/** The rows `bytes` hold, by the file's name; undefined when they are none. */
export function rowsOf(name: string, bytes: Uint8Array): Row[] | undefined {
  if (/\.json$/i.test(name)) {
    try {
      const read: unknown = JSON.parse(decodeText(bytes));
      return Array.isArray(read) && read.every(isRow) ? read : undefined;
    } catch {
      return;
    }
  }
  if (!/\.(csv|tsv)$/i.test(name)) return;
  const [head, ...lines] = parseCsv(decodeText(bytes), /\.tsv$/i.test(name) ? "\t" : undefined);
  if (!head) return;
  // a column without a name, or with one that is taken, goes by its number
  const names: string[] = [];
  head.forEach((text, i) => {
    const given = text.trim();
    let name = given && !names.includes(given) ? given : `${i + 1}`;
    while (names.includes(name)) name += "'";
    names.push(name);
  });
  return lines
    .filter((line) => line.some((value) => value.trim()))
    .map((line) => Object.fromEntries(names.map((column, i) => [column, line[i] ?? ""])));
}
