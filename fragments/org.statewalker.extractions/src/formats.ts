// The files that tables are saved in: Parquet, or texts that read well in git, CSV and JSON lines. A row is
// a line there, in the order of the files, so a changed document changes only its own lines.

import { SAVES, type Save } from "./api.js";
import { type Column, isOurs, parquetOf } from "./parquet.js";

/** Whether a file's name is one that a table could have. */
export const isSaved = (name: string) => SAVES.some((save) => name.endsWith(`.${save}`));

/** A value as JSON, a decimal as a number with all its digits. */
const jsonOf = (value: unknown, type: Column["type"]) =>
  value === null || value === undefined
    ? "null"
    : type === "decimal"
      ? String(value)
      : JSON.stringify(value);

const cellOf = (value: unknown, type: Column["type"]) => {
  if (value === null || value === undefined) return "";
  const text = type === "json" ? JSON.stringify(value) : String(value);
  // an empty text is not a missing one
  return text === "" || /[",\r\n]|^\s|\s$/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

const headOf = (columns: readonly Column[]) => columns.map((c) => cellOf(c.name, "text")).join(",");

/** The table `name` as the bytes of its file. */
export function bytesOf(save: Save, name: string, columns: readonly Column[]): Uint8Array {
  if (save === "parquet") return parquetOf(name, columns);
  const lines = (columns[0]?.data ?? []).map((_, i) =>
    save === "csv"
      ? columns.map((c) => cellOf(c.data[i], c.type)).join(",")
      : `{${columns.map((c) => `${JSON.stringify(c.name)}:${jsonOf(c.data[i], c.type)}`).join(",")}}`,
  );
  const all = save === "csv" ? [headOf(columns), ...lines] : lines;
  return new TextEncoder().encode(all.map((line) => `${line}\n`).join(""));
}

/** Whether the file in the place of a table was made here. A text can hold no mark: it has to be one
 * that was written (`known`), or to have the table's own columns. */
export function madeHere(
  save: Save,
  name: string,
  bytes: Uint8Array,
  columns: readonly Column[],
  known: boolean,
): boolean {
  if (save === "parquet") return isOurs(bytes, name);
  if (known || !bytes.length) return true;
  const end = bytes.indexOf(10);
  const first = new TextDecoder().decode(end < 0 ? bytes : bytes.subarray(0, end)).trimEnd();
  if (save === "csv") return first === headOf(columns);
  try {
    return Object.keys(JSON.parse(first)).join() === columns.map((c) => c.name).join();
  } catch {
    return false;
  }
}
