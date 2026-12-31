// A CSV or TSV file changed by its cells' names: only the fields that change are written, in the
// file's own separator, line ends and encoding.

import type { ChangedPlace, DocumentEdit, EditedDocument } from "@statewalker/system.files/api";
import { NotEdited, Unreadable } from "@statewalker/system.files/content";
import { decodeText, parseCsv, separatorOf } from "@statewalker/system.files/csv";
import { areaOf, nameOf } from "../excel/formula.js";
import type { CellValue } from "../excel/workbook.js";
import { MAX_FILE } from "../parts.js";
import { type NamedCells, rowsShown } from "../table.js";

const cannot = (edit: number, what: string) => new NotEdited("cannot-change", { edit, what });

/** The file's text, and how it is written back. */
function textOf(bytes: Uint8Array): { text: string; encode(text: string): Uint8Array | undefined } {
  if (bytes.length > MAX_FILE) throw new Unreadable("too-large");
  const text = decodeText(bytes);
  const [a, b, c] = bytes;
  const wide = (a === 0xff && b === 0xfe) || (a === 0xfe && b === 0xff);
  if (wide) {
    const little = a === 0xff;
    return {
      text,
      encode(next) {
        const made = new DataView(new ArrayBuffer(2 + next.length * 2));
        made.setUint16(0, 0xfeff, little);
        for (let i = 0; i < next.length; i++) made.setUint16(2 + i * 2, next.charCodeAt(i), little);
        return new Uint8Array(made.buffer);
      },
    };
  }
  const utf8 = (next: string) => {
    const marked = a === 0xef && b === 0xbb && c === 0xbf;
    return new TextEncoder().encode(marked ? `\ufeff${next}` : next);
  };
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { text, encode: utf8 };
  } catch {
    if (bytes.includes(0)) throw new Unreadable("not-text");
  }
  // read as Windows-1252, a byte a letter. It may be another of its kind (1251 for Russian): its bytes
  // are written back as they are, and a letter that is none of its own has no byte to be written as
  const known = new Map(
    [...new TextDecoder("windows-1252").decode(Uint8Array.from({ length: 256 }, (_, i) => i))].map(
      (letter, i) => [letter, i],
    ),
  );
  return {
    text,
    encode(next) {
      const made = new Uint8Array(next.length);
      for (let i = 0; i < next.length; i++) {
        const byte = known.get(next[i] as string);
        if (byte === undefined) return undefined;
        made[i] = byte;
      }
      return made;
    },
  };
}

/** The rows of `text` as they are written: each field's own letters, quotes too, and the line's
 * end. Joined again they are the text. */
function rawRows(text: string, separator: string): { fields: string[]; end: string }[] {
  const rows: { fields: string[]; end: string }[] = [];
  let fields: string[] = [];
  let i = 0;
  while (i < text.length) {
    const from = i;
    if (text[i] === '"')
      for (i++; i < text.length; i++) {
        const end = text.indexOf('"', i);
        i = end < 0 ? text.length : end + 1;
        if (text[i] !== '"') break;
      }
    while (i < text.length && text[i] !== separator && text[i] !== "\n" && text[i] !== "\r") i++;
    fields.push(text.slice(from, i));
    if (text[i] === separator) {
      i++;
      if (i < text.length) continue;
      fields.push("");
    }
    const end = /^(\r\n|\n|\r)?/.exec(text.slice(i, i + 2))?.[0] ?? "";
    i += end.length;
    rows.push({ fields, end });
    fields = [];
  }
  return rows;
}

const separatorFor = (name: string, text: string) => {
  const found = separatorOf(text);
  const first = /^[^\r\n]*/.exec(text)?.[0] ?? "";
  // one column says nothing of what parts them
  return /\.tsv$/i.test(name) && (first.includes("\t") || !first.includes(found)) ? "\t" : found;
};

export function editCsv(
  name: string,
  bytes: Uint8Array,
  edits: readonly DocumentEdit[],
): EditedDocument {
  const { text, encode } = textOf(bytes);
  const separator = separatorFor(name, text);
  const rows = rawRows(text, separator);
  const line = rows[0]?.end || "\n";
  const plain = (field: string) => parseCsv(field, separator)[0]?.[0] ?? "";
  const written = (value: CellValue, edit: number, row: number, old = "") => {
    const said = typeof value === "boolean" ? String(value).toUpperCase() : String(value);
    if (typeof value === "string" && /^=./s.test(value))
      throw cannot(edit, "a CSV file, which holds no formulas");
    const words = said.replace(/^'(?==)/, "");
    // what a spreadsheet would run as a formula is not brought in as text either
    if (/^\s*=/.test(words)) throw cannot(edit, "a CSV file, which holds no formulas");
    const quoted =
      old.startsWith('"') ||
      /["\r\n]|^\s|\s$/.test(words) ||
      words.includes(separator) ||
      // the first line tells what parts the fields: nothing else in it may seem to
      (row === 1 && /[,;\t|]/.test(words));
    return quoted ? `"${words.replaceAll('"', '""')}"` : words;
  };
  const places: ChangedPlace[] = [];
  for (const [i, edit] of edits.entries()) {
    const n = i + 1;
    if (edit.do !== "set-cells" && edit.do !== "add-rows")
      throw cannot(n, "a CSV file: `set-cells` and `add-rows` change it, or `edit` as a text");
    if (edit.sheet !== undefined) throw cannot(n, "a CSV file, which has no sheets");
    if (edit.do === "add-rows") {
      const last = rows.at(-1);
      if (last && !last.end) last.end = line;
      const from = rows.length + 1;
      const width = Math.max(1, rows[0]?.fields.length ?? 1);
      for (const row of edit.rows) {
        const fields = row.map((value) => written(value, n, rows.length + 1));
        while (fields.length < width) fields.push("");
        rows.push({ fields, end: line });
      }
      const where = rows.length > from ? `Rows ${from}–${rows.length}` : `Row ${from}`;
      places.push({ edit: n, where, after: rowsShown(edit.rows) });
      continue;
    }
    for (const { cell, value } of edit.cells) {
      const area = areaOf(cell);
      // a cell further down than the next row would leave empty lines
      if (!area || area.row > rows.length + 1) throw new NotEdited("no-cell", { edit: n });
      const { row, column } = area;
      if (row > rows.length) {
        const last = rows.at(-1);
        if (last && !last.end) last.end = line;
        rows.push({ fields: [], end: line });
      }
      const { fields } = rows[row - 1] as { fields: string[] };
      const old = fields[column] ?? "";
      while (fields.length <= column) fields.push("");
      const before = plain(old);
      fields[column] = written(value, n, row, old);
      const after = plain(fields[column] as string);
      if (before !== after) places.push({ edit: n, where: nameOf(row, column), before, after });
    }
  }
  const next = rows.map(({ fields, end }) => fields.join(separator) + end).join("");
  const made = encode(next);
  if (!made)
    throw cannot(
      1,
      "a CSV file in an older encoding, which has no such letters: save it as UTF-8 first",
    );
  return { bytes: made, places, left: [] };
}

/** The cells of a CSV file by their names. */
export function csvCells(name: string, bytes: Uint8Array): NamedCells {
  const { text } = textOf(bytes);
  const rows = parseCsv(text, separatorFor(name, text));
  const filled = (row: number) => (rows[row - 1] ?? []).flatMap((v, c) => (v ? [c] : []));
  return {
    rows: rows.flatMap((row, i) => (row.some(Boolean) ? [i + 1] : [])),
    filled,
    text: (row, column) => rows[row - 1]?.[column] ?? "",
  };
}
