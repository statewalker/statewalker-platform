// The tabs of an Excel file (.xlsx), and where the table stands in each: DuckDB reads a tab from its
// first row, so a title above the table would be taken for its header. The file is read as a stream,
// and of a tab only its cells' places are kept.

import { strFromU8, Unzip, UnzipInflate, unzipSync } from "fflate";

export interface Sheet {
  name: string;
  /** The table's cells, `A3:F120`; absent when the tab is empty. */
  range?: string;
  /** Whether its first row are the names of its columns. */
  header: boolean;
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
  /** The columns that hold something, in order, and which of them a text. */
  filled: number[];
  texts: number;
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
      if (this.first.length < LOOKED) this.first.push(rowOf(this.#at, cells));
    }
    this.#rest = text.slice(end);
  }
}

function rowOf(at: number, cells: string): Row {
  const filled: number[] = [];
  let texts = 0;
  let column = 0;
  CELL.lastIndex = 0;
  for (let m = CELL.exec(cells); m; m = CELL.exec(cells)) {
    const place = /^[A-Z]+/.exec(attribute(m[1] ?? "", "r") ?? "")?.[0];
    column = place ? columnOf(place) : column + 1;
    if (!/<(?:\w+:)?(?:v|t)(?:\s[^>]*)?>[^<]/.test(m[2] ?? "")) continue;
    filled.push(column);
    if (/^(s|str|inlineStr)$/.test(attribute(m[1] ?? "", "t") ?? "")) texts++;
  }
  return { at, filled, texts };
}

/** The table among a tab's rows: it starts at the first row nearly as wide as the widest (a title, a
 * date and a note above it fill a cell or two). */
export function tableAt({
  first,
  last,
}: Pick<Rows, "first" | "last">): Omit<Sheet, "name" | "unsaved"> {
  const rows = first.filter((r) => r.filled.length);
  const widest = Math.max(0, ...rows.map((r) => r.filled.length));
  const start = rows.find((r) => r.filled.length >= Math.max(1, Math.ceil(widest * 0.6)));
  if (!start) return { header: false };
  const from = rows.slice(rows.indexOf(start));
  const left = Math.min(...from.map((r) => r.filled[0] as number));
  const right = Math.max(...from.map((r) => r.filled.at(-1) as number));
  return {
    range: `${lettersOf(left)}${start.at}:${lettersOf(right)}${Math.max(last, start.at)}`,
    // names, one of them a year perhaps
    header: from.length > 1 && start.texts > start.filled.length / 2,
  };
}

/** The tabs of the file, in its order. */
export async function sheetsOf(file: Uint8Array): Promise<Sheet[]> {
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
  return tabs
    .filter((t) => /worksheets\//.test(t.path))
    .map(({ name, rows }) => ({ name, unsaved: rows.unsaved, ...tableAt(rows) }));
}
