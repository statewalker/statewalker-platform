// The tabs of an Excel file (.xlsx), and where the table stands in each: DuckDB reads a tab from its
// first row, so a title above the table would be taken for its header. The file is read as a stream,
// and of a tab only its cells' places are kept.

import { strFromU8, Unzip, UnzipInflate, unzipSync } from "fflate";

export interface Sheet {
  name: string;
  /** The table it is wanted as; absent when every tab is one. */
  as?: string;
  /** The table's cells, `A3:F120`; absent when the tab is empty. */
  range?: string;
  /** Whether its first row are the names of its columns; absent where that is not known. */
  header?: boolean;
  /** How many of its cells are formulas saved without their results, which read as empty. */
  unsaved: number;
}

/** `text` of XML, its entities read. */
const readText = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name: string) =>
    hex
      ? String.fromCodePoint(Number.parseInt(hex, 16))
      : dec
        ? String.fromCodePoint(Number(dec))
        : ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[name] ?? all),
  );
const attribute = (tag: string, name: string) => {
  const found = new RegExp(`(?:^|\\s)(?:\\w+:)?${name}="([^"]*)"`).exec(tag)?.[1];
  return found === undefined ? undefined : readText(found);
};

/** A column's number from its letters, from 1. */
const columnOf = (letters: string) =>
  [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
const lettersOf = (n: number): string =>
  n ? lettersOf(Math.floor((n - 1) / 26)) + String.fromCharCode(65 + ((n - 1) % 26)) : "";

interface Row {
  at: number;
  /** The columns that hold something, in order. A year may name a column, as a text does. */
  filled: { column: number; kind: "text" | "year" | "other" }[];
}

/** How many rows are looked at to find the table's first. */
const LOOKED = 60;
const CELL = /<(?:\w+:)?c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g;
const ROW = /<(?:\w+:)?row(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g;

/** The formulas without results among a row's cells: written by a program that does not calculate. */
function unsavedOf(cells: string): number {
  if (!/<(?:\w+:)?f[\s>/]/.test(cells)) return 0;
  return [...cells.matchAll(CELL)].filter(
    ([, tag = "", cell = ""]) =>
      /<(?:\w+:)?f[\s>/]/.test(cell) &&
      !/<(?:\w+:)?v>[^<]/.test(cell) &&
      // a text's result may be the empty text
      attribute(tag, "t") !== "str",
  ).length;
}

/** Reads a tab's rows as its XML comes. */
class Rows {
  first: Row[] = [];
  last = 0;
  /** The first and the last column that hold something below the rows of `first`. */
  left = Number.POSITIVE_INFINITY;
  right = 0;
  unsaved = 0;
  #rest = "";
  #at = 0;
  #decoder = new TextDecoder();
  add(bytes: Uint8Array, final: boolean) {
    const text = this.#rest + this.#decoder.decode(bytes, { stream: !final });
    ROW.lastIndex = 0;
    let end = 0;
    for (let m = ROW.exec(text); m; m = ROW.exec(text)) {
      end = ROW.lastIndex;
      this.#at = Number(attribute(m[1] ?? "", "r") ?? this.#at + 1);
      const cells = m[2] ?? "";
      this.unsaved += unsavedOf(cells);
      if (!/<(?:\w+:)?(v|t)[\s>]/.test(cells)) continue;
      this.last = this.#at;
      const row = rowOf(this.#at, cells);
      if (this.first.length < LOOKED) this.first.push(row);
      else if (row.filled.length) {
        this.left = Math.min(this.left, row.filled[0]?.column as number);
        this.right = Math.max(this.right, row.filled.at(-1)?.column as number);
      }
    }
    this.#rest = text.slice(end);
  }
}

function rowOf(at: number, cells: string): Row {
  const filled: Row["filled"] = [];
  let column = 0;
  CELL.lastIndex = 0;
  for (let m = CELL.exec(cells); m; m = CELL.exec(cells)) {
    const place = /^[A-Z]+/.exec(attribute(m[1] ?? "", "r") ?? "")?.[0];
    column = place ? columnOf(place) : column + 1;
    if (!/<(?:\w+:)?(?:v|t)(?:\s[^>]*)?>[^<]/.test(m[2] ?? "")) continue;
    const text = /^(s|str|inlineStr)$/.test(attribute(m[1] ?? "", "t") ?? "");
    const year = /<(?:\w+:)?v>(?:19|20)\d\d</.test(m[2] ?? "");
    filled.push({ column, kind: text ? "text" : year ? "year" : "other" });
  }
  return { at, filled };
}

/** Whether `rows` start with the names of their columns: words, some of them years perhaps
 * ("Item, 2025, 2026"), above a row that is not of the same kind. */
function named([names, next]: readonly Row[]): boolean {
  if (!names || !next) return false;
  const how = (row: Row, kind: string) => row.filled.filter((c) => c.kind === kind).length;
  const [texts, years] = [how(names, "text"), how(names, "year")];
  if (!years) return texts > names.filled.length / 2;
  const alike = how(next, "text") === texts && how(next, "year") === years;
  return texts > 0 && texts + years > names.filled.length / 2 && !alike;
}

/** The table among a tab's rows: it starts at the first row nearly as wide as the widest (a title, a
 * date and a note above it fill a cell or two). `range` says its cells instead. */
export function tableAt(
  { first, last, left, right }: Pick<Rows, "first" | "last" | "left" | "right">,
  range?: string,
): Omit<Sheet, "name" | "unsaved"> {
  const rows = first.filter((r) => r.filled.length);
  const given = /([A-Z]+)(\d+):([A-Z]+)\d+/.exec(range?.replaceAll("$", "").toUpperCase() ?? "");
  if (range && given) {
    const [from, to] = [columnOf(given[1] as string), columnOf(given[3] as string)];
    const inside = rows
      .filter((r) => r.at >= Number(given[2]))
      .map((r) => ({
        at: r.at,
        filled: r.filled.filter((c) => c.column >= from && c.column <= to),
      }))
      .filter((r) => r.filled.length);
    // further down than was looked at: DuckDB finds out
    if (!inside.length) return { range: given[0] };
    return { range: given[0], header: inside[0]?.at === Number(given[2]) && named(inside) };
  }
  const widest = Math.max(0, ...rows.map((r) => r.filled.length));
  const start = rows.find((r) => r.filled.length >= Math.max(1, Math.ceil(widest * 0.6)));
  if (!start) return {};
  const from = rows.slice(rows.indexOf(start));
  const first_ = Math.min(left, ...from.map((r) => r.filled[0]?.column as number));
  const last_ = Math.max(right, ...from.map((r) => r.filled.at(-1)?.column as number));
  return {
    range: `${lettersOf(first_)}${start.at}:${lettersOf(last_)}${Math.max(last, start.at)}`,
    header: named(from),
  };
}

/** A table wanted of a file: the tab it is, the first when it says none, and its cells there. */
export interface Wanted {
  name: string;
  sheet?: string;
  range?: string;
}

/** The tabs of the file, in its order; the cells of a tab's table as `ranges` say, where they do.
 * With `wanted`, those tables alone, in that order; one whose tab is gone has no cells. */
export async function sheetsOf(
  file: Uint8Array,
  ranges: Readonly<Record<string, string>> = {},
  wanted?: readonly Wanted[],
): Promise<(Sheet & { gone?: true })[]> {
  const small = unzipSync(file, {
    filter: ({ name }) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels)$/.test(name),
  });
  const read = (name: string) => strFromU8(small[name] ?? new Uint8Array());
  const targets = new Map(
    [...read("xl/_rels/workbook.xml.rels").matchAll(/<(?:\w+:)?Relationship\s([^>]*)>/g)].map(
      ([, tag = ""]) => [attribute(tag, "Id"), attribute(tag, "Target") ?? ""],
    ),
  );
  const tabs = [...read("xl/workbook.xml").matchAll(/<(?:\w+:)?sheet\s([^>]*)>/g)].map(
    ([, tag = ""]) => {
      const target = targets.get(attribute(tag, "r:id") ?? attribute(tag, "id")) ?? "";
      const path = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
      return { name: attribute(tag, "name") ?? "", path, rows: new Rows() };
    },
  );
  const byPath = new Map(tabs.map((t) => [t.path, t.rows]));
  const unzip = new Unzip((entry) => {
    const rows = byPath.get(entry.name);
    if (!rows) return;
    entry.ondata = (error, data, final) => {
      if (error) throw error;
      rows.add(data, final);
    };
    entry.start();
  });
  unzip.register(UnzipInflate);
  // a part at a time: a tab may be many times the size of its file
  for (let at = 0; at < file.length; at += 65_536) {
    unzip.push(file.subarray(at, at + 65_536), at + 65_536 >= file.length);
    if (at % (65_536 * 64) === 0) await new Promise((next) => setTimeout(next, 0));
  }
  const sheets = tabs.filter((t) => /worksheets\//.test(t.path));
  if (!wanted)
    return sheets.map(({ name, rows }) => ({
      name,
      unsaved: rows.unsaved,
      ...tableAt(rows, ranges[name]),
    }));
  return wanted.map(({ name: as, sheet, range }) => {
    const tab = sheet === undefined ? sheets[0] : sheets.find((t) => t.name === sheet);
    if (!tab) return { name: sheet ?? "", as, unsaved: 0, gone: true };
    return { name: tab.name, as, unsaved: tab.rows.unsaved, ...tableAt(tab.rows, range) };
  });
}
