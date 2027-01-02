// A SQLite file read by ranges, in plain JavaScript: its tables and indexes are trees of pages, and a
// row is found by a few of them. Nothing of it is trusted: a page that is not there, a tree that goes
// round or a length that can't be ends the reading (https://www.sqlite.org/fileformat2.html).

import { NotTiles, type Read } from "./table.js";

export type Value = number | string | Uint8Array | null;
export type Row = Value[];

/** So many bytes come at once when one row is looked for, and when all are walked through. */
export const NEAR = 2 ** 16;
export const FAR = 2 ** 20;
/** So many blocks of a file are kept. */
const KEPT = 64;
const KEPT_FAR = 16;
/** No tree is deeper: of pages that have two others each, that is a billion pages. */
const DEEP = 30;
/** The longest row, the longest key of one, the most values in it, and the longest text of a table. */
const LONGEST = 2 ** 25;
const KEY = 4096;
const COLUMNS = 2000;
const TEXT = 2 ** 16;

const broken = (what = "its pages are broken") => new NotTiles(what);
const viewOf = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** The number at `o`, and the place after it. */
function varint(b: Uint8Array, o: number): [value: number, after: number] {
  let v = 0;
  for (let i = 0; i < 8; i++) {
    const c = b[o + i];
    if (c === undefined) throw broken();
    v = v * 128 + (c & 127);
    if (c < 128) return [safe(v), o + i + 1];
  }
  if (o + 9 > b.length) throw broken();
  let big = 0n;
  for (let i = 0; i < 8; i++) big = (big << 7n) | BigInt((b[o + i] as number) & 127);
  big = (big << 8n) | BigInt(b[o + 8] as number);
  return [safe(Number(BigInt.asIntN(64, big))), o + 9];
}
/** Numbers so large are two that look the same. */
function safe(n: number): number {
  if (!Number.isSafeInteger(n)) throw new NotTiles("its numbers are too large");
  return n;
}

const SIZES = [0, 1, 2, 3, 4, 6, 8, 8, 0, 0];
const utf8 = new TextDecoder();

/** What lies in a row's own page is not enough. */
const CUT = new NotTiles("its pages are broken");
/** The first `most` values of a row. Of bytes those that `b` has, when `lengths` is to be told. */
export function valuesOf(
  b: Uint8Array,
  most = Number.POSITIVE_INFINITY,
  lengths?: number[],
  text = utf8,
): Row {
  let [end, o] = varint(b, 0);
  if (end > b.length || end < 1) throw broken();
  let at = end;
  const out: Row = [];
  while (o < end && out.length < most) {
    if (out.length === COLUMNS) throw broken();
    const [type, after] = varint(b, o);
    o = after;
    if (type < 0 || type === 10 || type === 11) throw broken();
    const size = type < 10 ? (SIZES[type] as number) : Math.floor((type - 12) / 2);
    lengths?.push(size);
    if (type === 0) out.push(null);
    else if (type >= 12) {
      if (at + size > b.length && (!lengths || type % 2)) throw CUT;
      const bytes = b.subarray(at, at + size);
      out.push(type % 2 ? text.decode(bytes) : bytes);
    } else if (type >= 8) out.push(type - 8);
    else {
      if (at + size > b.length) throw CUT;
      if (type === 7) out.push(viewOf(b).getFloat64(at));
      else {
        let n = 0n;
        for (let i = 0; i < size; i++) n = (n << 8n) | BigInt(b[at + i] as number);
        out.push(safe(Number(BigInt.asIntN(size * 8, n))));
      }
    }
    at += size;
  }
  return out;
}

const encoder = new TextEncoder();
const orderOf = (v: Value | undefined) =>
  v === null || v === undefined ? 0 : typeof v === "number" ? 1 : typeof v === "string" ? 2 : 3;
/** As SQLite sorts them. */
function compared(a: Value | undefined, b: Value | undefined): number {
  const [kind, other] = [orderOf(a), orderOf(b)];
  if (kind !== other || kind === 0) return kind - other;
  if (kind === 1) return (a as number) - (b as number);
  const bytes = (v: unknown) => (typeof v === "string" ? encoder.encode(v) : (v as Uint8Array));
  const [x, y] = [bytes(a), bytes(b)];
  for (let i = 0; i < x.length && i < y.length; i++)
    if (x[i] !== y[i]) return (x[i] as number) - (y[i] as number);
  return x.length - y.length;
}

// ---- what a table is ----------------------------------------------------------------------------

export interface Table {
  name: string;
  root: number;
  columns: string[];
  /** The column that is the row's number. */
  numbered?: string;
  /** It is a tree by these columns, and has no numbers of rows. */
  keyed?: string[];
  indexes: { root: number; columns: string[] }[];
}

/** The closing signs of what stands in quotes. */
const QUOTES: Record<string, string> = { "'": "'", '"': '"', "`": "`", "[": "]" };
/** `sql` cut at the commas in its first brackets, but for those in further brackets or in quotes, and
 * without comments. Undefined when they don't close. Each sign is looked at once: the text is a
 * stranger's. */
function cutUp(sql: string): { before: string; parts: string[]; after: string } | undefined {
  const parts: string[] = [];
  let [before, depth, from] = ["", 0, 0];
  let words: string[] = [];
  const upTo = (at: number, next: number) => {
    words.push(sql.slice(from, at));
    from = next;
  };
  const part = () => {
    const text = words.join("").trim();
    words = [];
    return text;
  };
  for (let i = 0; i < sql.length; i++) {
    const sign = sql[i] as string;
    const comment =
      sign === "-" && sql[i + 1] === "-" ? "\n" : sign + sql[i + 1] === "/*" ? "*/" : "";
    const closing = comment || QUOTES[sign];
    if (closing) {
      const end = sql.indexOf(closing, i + (comment ? 2 : 1));
      if (end < 0) return undefined;
      if (comment) {
        upTo(i, end + closing.length);
        words.push(" ");
      }
      // a quote that is doubled begins the next piece of the same name
      i = end + closing.length - 1;
    } else if (sign === "(" && depth++ === 0) {
      upTo(i, i + 1);
      before = part();
    } else if (sign === ")" && --depth <= 0) {
      if (depth < 0) return undefined;
      upTo(i, i + 1);
      parts.push(part());
      return { before, parts, after: sql.slice(i + 1) };
    } else if (sign === "," && depth === 1) {
      upTo(i, i + 1);
      parts.push(part());
    }
  }
  return undefined;
}
/** The name that `text` begins with, in small letters, and what follows. */
function nameIn(text: string): [name: string, rest: string] {
  const [all = "", ...names] =
    /^\s*(?:"((?:[^"]|"")*)"|`((?:[^`]|``)*)`|\[([^\]]*)\]|'((?:[^']|'')*)'|([^\s(,]+))/.exec(
      text,
    ) ?? [];
  const name = names.find((n) => n !== undefined) ?? "";
  return [name.toLowerCase(), text.slice(all.length)];
}
/** The columns in the brackets of `text`; none when it sorts them in a way of its own. */
function columnsIn(text: string): string[] {
  const parts = cutUp(text)?.parts ?? [];
  const names = parts.map(nameIn);
  return names.some(([, rest]) => /\b(desc|collate)\b/i.test(rest)) ? [] : names.map(([n]) => n);
}

/** The table that `sql` made, without the indexes made since; with those it has by itself, `own`. */
function tableFrom(name: string, root: number, sql: string) {
  const cut = cutUp(sql);
  if (!cut) return undefined;
  const columns: string[] = [];
  const own: string[][] = [];
  const integers = new Set<string>();
  let first: string[] = [];
  for (const part of cut.parts) {
    const bare = part.replace(/^constraint\s+("[^"]*"|\S+)\s+/i, "");
    if (/^(primary\s+key|unique|check|foreign\s+key)\b/i.test(bare)) {
      const its = columnsIn(bare);
      if (/^primary/i.test(bare)) first = its;
      if (/^(primary|unique)/i.test(bare)) own.push(its);
      continue;
    }
    const [column, rest] = nameIn(part);
    columns.push(column);
    if (/^\s*integer\b/i.test(rest)) integers.add(column);
    const its = /\b(collate|desc)\b/i.test(rest) ? [] : [column];
    if (/\bprimary\s+key\b/i.test(rest)) {
      first = its;
      own.push(its);
    }
    if (/\bunique\b/i.test(rest)) own.push(its);
  }
  const table: Table = { name, root, columns, indexes: [] };
  if (/without\s+rowid/i.test(cut.after)) table.keyed = first;
  else if (first.length === 1 && integers.has(first[0] as string)) table.numbered = first[0];
  const names = new Set<string>();
  return {
    table,
    own: own.filter((its) => {
      const same = its.join("\n");
      if (names.has(same) && same) return false;
      names.add(same);
      return !(table.numbered !== undefined && same === table.numbered);
    }),
  };
}

// ---- the file -----------------------------------------------------------------------------------

/** What a page of a tree holds. */
interface Cells {
  page: Uint8Array;
  view: DataView;
  kind: number;
  inner: boolean;
  count: number;
  head: number;
}
/** A row where it lies: what of it is in its page, and where the rest begins. */
interface Cell {
  /** The row's number, in a table that has them. */
  id: number;
  length: number;
  here: Uint8Array;
  /** The first page of the rest; 0 when there is none. */
  next: number;
}

export class Database {
  readonly tables = new Map<string, Table>();
  /** What was read last, in blocks. */
  readonly #blocks = new Map<number, Promise<Uint8Array>>();
  #block = NEAR;
  #text = utf8;

  private constructor(
    private readonly read: Read,
    private readonly size: number,
    private readonly side: number,
    private readonly used: number,
  ) {}

  static async open(read: Read, size: number): Promise<Database> {
    const head = await read(0, Math.min(100, size));
    if (head.length < 100 || !isDatabase(head)) throw new NotTiles("it is no MBTiles file");
    const view = viewOf(head);
    const side = view.getUint16(16) === 1 ? 65_536 : view.getUint16(16);
    const used = side - (head[20] as number);
    if (side < 512 || (side & (side - 1)) !== 0 || used < 480) throw broken();
    // it tells its pages where it was written last by a SQLite that does
    const told = view.getUint32(24) === view.getUint32(92) ? view.getUint32(28) : 0;
    if (told * side > size) throw new NotTiles("it is cut off");
    const database = new Database(read, size, side, used);
    const coded = view.getUint32(56);
    if (coded === 2) database.#text = new TextDecoder("utf-16le");
    if (coded === 3) database.#text = new TextDecoder("utf-16be");
    await database.#schema();
    return database;
  }

  /** All is to be walked through, or single rows are looked for. */
  far(far: boolean): void {
    const block = Math.max(this.side, far ? FAR : NEAR);
    if (block !== this.#block) this.#blocks.clear();
    this.#block = block;
  }

  async #schema() {
    this.far(false);
    const indexes: { table: string; name: string; root: number; sql: string }[] = [];
    const own = new Map<string, string[][]>();
    let rows = 0;
    for await (const cell of this.#walk(1)) {
      if (++rows > 10_000) throw broken();
      const [type, name, of, root, sql] = valuesOf(
        await this.#whole(cell),
        5,
        undefined,
        this.#text,
      );
      if (typeof sql === "string" && sql.length + String(name).length > TEXT) continue;
      if (typeof name !== "string" || typeof of !== "string" || typeof root !== "number") continue;
      if (type === "index")
        indexes.push({
          table: of.toLowerCase(),
          name,
          root,
          sql: typeof sql === "string" ? sql : "",
        });
      if (type !== "table" || typeof sql !== "string") continue;
      const made = tableFrom(name.toLowerCase(), root, sql);
      if (!made) continue;
      this.tables.set(made.table.name, made.table);
      own.set(made.table.name, made.own);
    }
    for (const { table, name, root, sql } of indexes) {
      const its = this.tables.get(table);
      // an index of some rows only finds no others
      if (!its || its.keyed || /\)\s*where\b/i.test(sql)) continue;
      const number = Number(/^sqlite_autoindex_.*_(\d+)$/i.exec(name)?.[1]);
      const columns = sql ? columnsIn(sql) : (own.get(table)?.[number - 1] ?? []);
      if (columns.length) its.indexes.push({ root, columns });
    }
  }

  async #page(n: number): Promise<Uint8Array> {
    if (!Number.isInteger(n) || n < 1 || n * this.side > this.size) throw broken();
    const at = (n - 1) * this.side;
    const size = this.#block;
    const number = Math.floor(at / size);
    let block = this.#blocks.get(number);
    if (block) this.#blocks.delete(number);
    else {
      const from = number * size;
      block = this.read(from, Math.min(size, this.size - from));
      block.catch(() => this.#blocks.delete(number));
      for (const old of this.#blocks.keys()) {
        if (this.#blocks.size < (size > NEAR ? KEPT_FAR : KEPT)) break;
        this.#blocks.delete(old);
      }
    }
    // the one that was used last is the last to go
    this.#blocks.set(number, block);
    const from = at - number * size;
    const page = (await block).subarray(from, from + this.side);
    if (page.length < this.side) throw new NotTiles("it is cut off");
    return page;
  }

  async #cells(n: number, tree: "rows" | "keys"): Promise<Cells> {
    const page = await this.#page(n);
    const view = viewOf(page);
    const at = n === 1 ? 100 : 0;
    const kind = page[at] as number;
    if (!(tree === "rows" ? kind === 5 || kind === 13 : kind === 2 || kind === 10)) throw broken();
    const inner = kind < 8;
    const count = view.getUint16(at + 3);
    const head = at + (inner ? 12 : 8);
    if (head + 2 * count > page.length) throw broken();
    return { page, view, kind, inner, count, head };
  }
  #place({ view, page, head }: Cells, i: number): number {
    const at = view.getUint16(head + 2 * i);
    if (at + 4 > page.length) throw broken();
    return at;
  }
  /** The page below, before the cell `i`; after the last one for `i` = count. */
  #below(cells: Cells, i: number): number {
    return cells.view.getUint32(i < cells.count ? this.#place(cells, i) : cells.head - 4);
  }
  #cell(cells: Cells, i: number): Cell {
    const { page, view, kind, inner } = cells;
    let at = this.#place(cells, i) + (inner ? 4 : 0);
    let length = 0;
    [length, at] = varint(page, at);
    let id = 0;
    if (kind === 13) [id, at] = varint(page, at);
    if (length < 0 || length > LONGEST) throw broken("one of its rows is too long");
    const { used } = this;
    const most = kind === 13 ? used - 35 : Math.floor(((used - 12) * 64) / 255) - 23;
    let here = length;
    if (length > most) {
      const least = Math.floor(((used - 12) * 32) / 255) - 23;
      here = least + ((length - least) % (used - 4));
      if (here > most) here = least;
    }
    const rest = here < length;
    if (at + here + (rest ? 4 : 0) > page.length) throw broken();
    return {
      ...{ id, length },
      here: page.subarray(at, at + here),
      next: rest ? view.getUint32(at + here) : 0,
    };
  }
  /** The row with what of it lies in other pages. */
  async #whole({ length, here, next }: Cell): Promise<Uint8Array> {
    if (!next) return here;
    const out = new Uint8Array(length);
    out.set(here);
    for (let at = here.length; at < length; ) {
      const page = await this.#page(next);
      const size = Math.min(this.used - 4, length - at);
      out.set(page.subarray(4, 4 + size), at);
      at += size;
      next = viewOf(page).getUint32(0);
    }
    return out;
  }

  /** The cells of a tree, in its order. */
  async *#walk(root: number, tree: "rows" | "keys" = "rows"): AsyncGenerator<Cell> {
    // a tree that goes round would have more pages than the file
    let left = Math.floor(this.size / this.side);
    // and rows that share their bytes more of them
    let bytes = this.size;
    const cell = (cells: Cells, i: number) => {
      const its = this.#cell(cells, i);
      bytes -= its.length;
      if (bytes < 0) throw broken();
      return its;
    };
    const path: { cells: Cells; i: number }[] = [];
    const enter = async (n: number) => {
      if (left-- <= 0 || path.length >= DEEP) throw broken();
      path.push({ cells: await this.#cells(n, tree), i: 0 });
    };
    await enter(root);
    for (let top = path.at(-1); top; top = path.at(-1)) {
      const { cells } = top;
      if (!cells.inner) {
        for (let i = 0; i < cells.count; i++) yield cell(cells, i);
        path.pop();
        continue;
      }
      // a tree of keys has rows between the pages below too
      if (top.i > 0 && tree === "keys" && top.i <= cells.count) yield cell(cells, top.i - 1);
      if (top.i > cells.count) path.pop();
      else await enter(this.#below(cells, top.i++));
    }
  }

  /** All rows: their number and their values. `near` gives the first bytes only of a long value, and
   * tells the lengths: the rest lies elsewhere. */
  async *rows(table: Table): AsyncGenerator<{
    id: number;
    near(lengths: number[]): Promise<Row>;
    all(): Promise<Row>;
  }> {
    for await (const cell of this.#walk(table.root, table.keyed ? "keys" : "rows"))
      yield {
        id: cell.id,
        near: async (lengths) => {
          try {
            return valuesOf(cell.here, undefined, lengths, this.#text);
          } catch (e) {
            // something short comes after something long
            if (e !== CUT || !cell.next) throw e;
            lengths.length = 0;
            return valuesOf(await this.#whole(cell), undefined, lengths, this.#text);
          }
        },
        all: async () => valuesOf(await this.#whole(cell), undefined, undefined, this.#text),
      };
  }

  /** How the values of a row lie in it. */
  order({ columns, keyed }: Table): string[] {
    return keyed ? [...keyed, ...columns.filter((column) => !keyed.includes(column))] : columns;
  }

  /** The row whose `columns` are `key`; undefined when there is none. `null`: nothing but reading all
   * of it would find it. */
  finder(table: Table, columns: readonly string[]) {
    const order = this.order(table);
    const same = (its: string[] = []) =>
      its.length >= columns.length &&
      its.slice(0, columns.length).every((c) => columns.includes(c));
    const keyOf = (its: string[], key: Value[]) =>
      its.slice(0, columns.length).map((column) => key[columns.indexOf(column)] as Value);
    const named = (row: Row | undefined, id: number) =>
      row &&
      ((column: string): Value | undefined =>
        column === table.numbered ? id : row[order.indexOf(column)]);
    if (table.keyed && same(table.keyed)) {
      const its = table.keyed;
      return async (key: Value[]) => named(await this.#byKey(table.root, keyOf(its, key)), 0);
    }
    if (columns.length === 1 && table.numbered === columns[0])
      return async ([id]: Value[]) =>
        typeof id === "number" ? named(await this.#byNumber(table.root, id), id) : undefined;
    const index = table.indexes.find((index) => same(index.columns));
    if (!index) return null;
    return async (key: Value[]) => {
      const id = (await this.#byKey(index.root, keyOf(index.columns, key)))?.at(-1);
      return typeof id === "number" ? named(await this.#byNumber(table.root, id), id) : undefined;
    };
  }

  async #byNumber(root: number, id: number): Promise<Row | undefined> {
    for (let [n, depth] = [root, 0]; depth < DEEP; depth++) {
      const cells = await this.#cells(n, "rows");
      let [low, high] = [0, cells.count];
      while (low < high) {
        const middle = (low + high) >> 1;
        const at = this.#place(cells, middle);
        const its = cells.inner
          ? varint(cells.page, at + 4)[0]
          : varint(cells.page, varint(cells.page, at)[1])[0];
        if (its < id) low = middle + 1;
        else high = middle;
      }
      if (cells.inner) {
        n = this.#below(cells, low);
        continue;
      }
      if (low === cells.count) return undefined;
      const cell = this.#cell(cells, low);
      return cell.id === id
        ? valuesOf(await this.#whole(cell), undefined, undefined, this.#text)
        : undefined;
    }
    throw broken();
  }
  /** The first `count` values of a row, which are mostly in its own page. */
  async #key(cell: Cell, count: number): Promise<Row> {
    try {
      return valuesOf(cell.here, count, undefined, this.#text);
    } catch (e) {
      if (e !== CUT || !cell.next || cell.length > KEY) throw e;
      return valuesOf(await this.#whole(cell), count, undefined, this.#text);
    }
  }
  /** The least and the largest number in `column`; undefined when no tree is sorted by it first. */
  async ends(table: Table, column: string): Promise<[number, number] | undefined> {
    const root =
      table.keyed?.[0] === column
        ? table.root
        : table.indexes.find(({ columns }) => columns[0] === column)?.root;
    if (root === undefined) return undefined;
    const end = async (last: boolean) => {
      for (let [n, depth] = [root, 0]; depth < DEEP; depth++) {
        const cells = await this.#cells(n, "keys");
        if (cells.inner) {
          n = this.#below(cells, last ? cells.count : 0);
          continue;
        }
        if (!cells.count) return undefined;
        return (await this.#key(this.#cell(cells, last ? cells.count - 1 : 0), 1))[0];
      }
      throw broken();
    };
    const [least, largest] = [await end(false), await end(true)];
    return typeof least === "number" && typeof largest === "number" ? [least, largest] : undefined;
  }
  /** The first row that begins with `key`. */
  async #byKey(root: number, key: Value[]): Promise<Row | undefined> {
    for (let [n, depth] = [root, 0]; depth < DEEP; depth++) {
      const cells = await this.#cells(n, "keys");
      let [low, high] = [0, cells.count];
      while (low < high) {
        const middle = (low + high) >> 1;
        const cell = this.#cell(cells, middle);
        const its = await this.#key(cell, key.length);
        let order = 0;
        for (let i = 0; i < key.length && !order; i++) order = compared(its[i], key[i]);
        if (!order) return valuesOf(await this.#whole(cell), undefined, undefined, this.#text);
        if (order < 0) low = middle + 1;
        else high = middle;
      }
      if (!cells.inner) return undefined;
      n = this.#below(cells, low);
    }
    throw broken();
  }
}

export const isDatabase = (head: Uint8Array) =>
  utf8.decode(head.subarray(0, 16)) === "SQLite format 3\0";
