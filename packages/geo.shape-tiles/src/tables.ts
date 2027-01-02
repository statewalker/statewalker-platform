// A GeoJSON file of very many shapes in the instance of a fragment's server part that is its own. Its
// features stand in tables, each as it is written and as what is drawn of it, with the cells it lies
// in. Tiles are cut from them and kept until something in them changes. The file is written again a
// while after a change, not with each. What a change is and how it is asked for, the fragment says.

import { Cutter } from "./cut.js";
import {
  Features,
  featureOf,
  HEAD,
  type Looks,
  type Projection,
  placeIn,
  projectionAt,
  TAIL,
  TooFar,
  Unread,
  WORLD,
} from "./geojson.js";
import { Kept, type Sql, type Wronged } from "./kept.js";
import {
  boxOfEdges,
  Cells,
  type Edges,
  edgesIn,
  edgesOf,
  FINE,
  FORMS,
  pack,
  type Shape,
  unpack,
  WIDE,
} from "./rings.js";
import { type Box, joined, nameOfTile, type Tile } from "./square.js";

/** The values an instance stores beside its tables, among its others. */
export interface Held {
  /** How the file was when it was read or written last. */
  stamp: string | null;
  rev: number;
  shapes: Meta | undefined;
}
interface State {
  get<K extends keyof Held>(key: K): Held[K];
  put<K extends keyof Held>(key: K, value: Held[K]): void;
}
/** What an instance has of its host: its tables, its alarm and its stored values, `Held` among them. */
export interface Its {
  readonly storage: {
    readonly sql: { exec(query: string, ...values: never[]): { toArray(): unknown[] } };
  };
  readonly state: { get(key: never): unknown; put(key: never, value: never): void };
  readonly alarm: { set(at: number): void };
}
export interface Options {
  /** Each place is where it is on the maps of the web, all of which the square is, and shapes look as
   * the map's page says. Else the file's first place is the middle, a unit is a meter there, and a
   * tile says how each shape looks. */
  world?: boolean;
  /** So many halvings of the square are the smallest cells. */
  deep?: number;
  /** So many changes of each can be taken back. */
  undo?: number;
}
/** So many of the properties that tiles were asked with have tiles that are kept. */
const WITH = 8;

/** A tile with more shapes is made of the four below it. */
const MANY = 2000;
/** The most tiles cut for one that is asked for; with more to do it is shown roughly at first. */
const AT_ONCE = 2;
/** The most meters, or numbers of the file, in a unit. */
const LARGEST = 1e9;
/** A text that is longer is not kept: a row has 2 MB. */
export const LONG = 1_500_000;
/** The file is written so long after the last change, and after the first at the latest; so much later
 * for each so many characters of it, as all of it is written. */
const QUIET = 2000;
const LATEST = 20_000;
const LATER = 1000;
const EACH = 20_000_000;
/** When nobody could write it, it is tried again so much later at the most. */
const SELDOM = 600_000;
/** What is sent at once of the file's text. */
const PAGE = 2_000_000;

/** What is known of the file and its shapes, beside the tables. */
export interface Meta {
  /** Meters in a unit, or the file's own numbers: as many as its places need. */
  step: number;
  projection?: Projection;
  /** What the file has around its features. */
  head: string;
  tail: string;
  /** How many features, and how many of them are shown. */
  count: number;
  shown: number;
  /** How many of each of `FORMS`; an older layer is counted once. */
  forms?: number[];
  /** Characters of text. */
  size: number;
  /** The id of the next one. */
  next: number;
  /** Where they are. */
  box?: Box;
  /** There are points. */
  dots: boolean;
  /** Why it can't be read. */
  problem?: { line: number; reason: string };
  /** The file is being read. */
  reading?: true;
  /** Grows with each change of a shape. */
  edits: number;
  /** What was changed is to be written into the file: since when, and when next. */
  due?: { first: number; at: number; tries: number };
  /** When the alarm comes. */
  wakes?: number;
}
const EMPTY: Meta = {
  ...{ step: 1, head: HEAD, tail: TAIL },
  ...{ count: 0, shown: 0, size: 0, next: 1, dots: false, edits: 0 },
};

export interface Row extends Record<string, unknown>, Edges {
  id: number;
  form: number;
  looks: string | null;
  data: ArrayBuffer;
  /** The value of the property that is asked for. */
  v?: string | number | null;
}
export const seenOf = (row: Row) => ({
  id: row.id,
  edges: row as Edges,
  shape: { form: FORMS[row.form], rings: unpack(row.data) } as Shape,
  looks: (row.looks ? JSON.parse(row.looks) : {}) as Looks,
  v: row.v,
});
/** A change of a feature: its text before and after, null where there is none. */
export interface Changed {
  id: number;
  before: string | null;
  after: string | null;
}
/** What a change made wrong. */
export interface Answer {
  changed: number;
  rev: number;
  tiles: string[];
}
/** Where the value of a property stands in a feature's text; undefined for a name that none can
 * have here. */
const pathOf = (by: string) =>
  by && by.length <= 200 && !by.includes('"') ? `$.properties."${by}"` : undefined;

export class ShapeTables {
  readonly sql: Sql;
  readonly #kept: Kept;
  readonly #state: State;
  /** Tiles that say a property's value, by its name. */
  readonly #with = new Map<string, Kept>();
  readonly #world: boolean;
  readonly #cells: Cells;
  readonly #undo: number;
  #meta: Meta;
  /** The file that is being read. */
  #reading: { features: Features; at: number; carried: Map<string, string | null> } | undefined;

  constructor(
    readonly ctx: Its,
    { world = false, deep = world ? 18 : 15, undo = 100 }: Options = {},
  ) {
    this.#state = ctx.state as unknown as State;
    this.#world = world;
    this.#cells = new Cells(deep);
    this.#undo = undo;
    this.sql = (query, ...values) =>
      ctx.storage.sql.exec(query, ...(values as never[])).toArray() as Record<string, unknown>[];
    for (const table of [
      "shapes (id INTEGER PRIMARY KEY, form INTEGER, x INTEGER, y INTEGER, r INTEGER, b INTEGER, looks TEXT, data BLOB)",
      "features (id INTEGER PRIMARY KEY, text TEXT)",
      "cells (cell INTEGER, id INTEGER, PRIMARY KEY (cell, id)) WITHOUT ROWID",
      // what is not in the file yet, as the file has it; null for what it has not
      "unsaved (id INTEGER PRIMARY KEY, filed TEXT)",
      // and what was not in it when another file was read
      "carried (filed TEXT, text TEXT)",
      // the tiles that were shown roughly until they are made
      "rough (name TEXT PRIMARY KEY)",
      // the properties that tiles are kept with: which table they have, the last used has the highest
      "asked (name TEXT PRIMARY KEY, n INTEGER, used INTEGER)",
      "steps (n INTEGER PRIMARY KEY, who TEXT, undone INTEGER)",
      "changes (step INTEGER, id INTEGER, before TEXT, after TEXT, PRIMARY KEY (step, id))",
    ])
      this.sql(`CREATE TABLE IF NOT EXISTS ${table}`);
    this.#kept = new Kept(this.sql);
    this.#meta = this.#state.get("shapes") ?? { ...EMPTY };
  }

  /** All or nothing: keeps what `work` made known of the shapes; nothing when it fails. */
  whole<T>(work: () => T): T {
    const was = { ...this.#meta };
    try {
      const made = work();
      this.#save();
      return made;
    } catch (e) {
      this.#meta = was;
      throw e;
    }
  }
  #save(): void {
    this.#state.put("shapes", this.#meta);
  }

  get rev(): number {
    return this.#state.get("rev");
  }
  get recent(): readonly Wronged[] {
    return this.#kept.recent;
  }
  /** How many there are of each of `FORMS`. */
  get forms(): readonly number[] {
    const { forms } = this.#meta;
    if (forms) return forms;
    const counted = FORMS.map(() => 0);
    for (const { form, n } of this.sql("SELECT form, count(*) AS n FROM shapes GROUP BY form"))
      counted[form as number] = n as number;
    this.#meta.forms = counted;
    this.#save();
    return counted;
  }
  /** The highest id that a feature has. */
  get last(): number {
    return this.#meta.next - 1;
  }
  get box(): Box | undefined {
    return this.#meta.box;
  }
  get problem() {
    return this.#meta.problem;
  }
  /** How many features there are, and how many of them are shown. */
  get count() {
    const { count, shown } = this.#meta;
    return { count, shown };
  }
  /** Grows with each change of a shape. */
  get edits(): number {
    return this.#meta.edits;
  }
  /** How places are laid on the square; a file without any is laid as its first one will be. */
  get projection(): Projection {
    this.#meta.projection ??= this.#world ? WORLD : projectionAt([0, 0], this.#meta.step);
    return this.#meta.projection;
  }

  // ---- the file ----------------------------------------------------------------------------------

  /** Another file comes, piece by piece. What was changed here and is not in the file yet is put
   * into that one too, feature by feature. */
  begin(step = 1): void {
    this.whole(() => {
      if (!this.#meta.reading)
        this.sql(
          "INSERT INTO carried SELECT u.filed, f.text FROM unsaved u LEFT JOIN features f ON f.id = u.id",
        );
      for (const table of [
        ...["shapes", "features", "cells", "unsaved", "rough", "steps", "changes"],
      ])
        this.sql(`DELETE FROM ${table}`);
      for (const kept of this.#allKept()) kept.forget();
      const { edits, wakes } = this.#meta;
      this.#meta = {
        ...EMPTY,
        forms: FORMS.map(() => 0),
        step,
        reading: true,
        edits: edits + 1,
        ...(wakes && { wakes }),
      };
      this.#state.put("stamp", null);
    });
    const carried = this.sql("SELECT filed, text FROM carried WHERE filed IS NOT NULL");
    this.#reading = {
      features: new Features(),
      at: 0,
      carried: new Map(carried.map((c) => [c.filed as string, c.text as string | null])),
    };
  }

  /** The next piece of the file, which begins at `at`. `again`: it is to be read from its start. */
  more(bytes: Uint8Array, at: number): { again?: true } {
    const reading = this.#reading;
    // this instance went to sleep meanwhile
    if (!reading || reading.at !== at) return this.#again(this.#meta.step);
    return this.#reads(() => {
      for (const text of reading.features.push(bytes)) this.#take(text);
      reading.at += bytes.length;
    });
  }
  /** The file is over, and was so. */
  end(stamp: string): { again?: true } {
    const reading = this.#reading;
    if (!reading) return this.#again(this.#meta.step);
    return this.#reads(() => {
      for (const text of reading.features.end()) this.#take(text);
      // what was made here
      for (const { text } of this.sql("SELECT text FROM carried WHERE filed IS NULL"))
        if (text) {
          this.#take(text as string);
          this.#mine(this.#meta.next - 1, null);
        }
      this.sql("DELETE FROM carried");
      const { head, tail } = reading.features;
      Object.assign(this.#meta, { head, tail });
      this.#over(stamp);
      if (this.sql("SELECT 1 FROM unsaved LIMIT 1").length) this.#unsaved();
      if (this.#isHeavy({ z: 0, x: 0, y: 0 })) this.#wake(Date.now());
    });
  }
  #over(stamp: string): void {
    this.#reading = undefined;
    delete this.#meta.reading;
    // tiles that were made, or are being made, of the part that was here
    for (const kept of this.#allKept()) kept.forget();
    this.#meta.edits++;
    this.#state.put("stamp", stamp);
    this.#state.put("rev", this.rev + 1);
  }
  #again(step: number): { again: true } {
    this.begin(step);
    return { again: true };
  }
  #reads(work: () => void): { again?: true } {
    try {
      this.whole(work);
      return {};
    } catch (e) {
      // its places are far from each other: each unit is more meters
      if (e instanceof TooFar) {
        if (this.#meta.step >= LARGEST)
          throw new Unread(this.#reading?.features.line ?? 1, "its places are too far apart");
        return this.#again(this.#meta.step * 10);
      }
      throw e;
    }
  }
  /** The file can't be read: nothing is shown until there is another. */
  wrong(stamp: string, problem: { line: number; reason: string }): void {
    this.begin();
    this.whole(() => {
      this.#meta.problem = problem;
      this.#over(stamp);
    });
  }

  /** A feature of the file. */
  #take(filed: string): void {
    const reading = this.#reading;
    const now = reading?.carried.get(filed);
    // the next one that says the same is another one
    if (now !== undefined) reading?.carried.delete(filed);
    const id = this.#meta.next++;
    // it was removed here: it goes when the file is written
    if (now !== null) this.#put(id, now ?? filed);
    if (now !== undefined) this.#mine(id, filed);
  }
  #mine(id: number, filed: string | null): void {
    this.sql("INSERT OR IGNORE INTO unsaved VALUES (?, ?)", id, filed);
  }

  /** Writes a feature as it is and as it is drawn; answers where it is. */
  #put(id: number, text: string): Box | undefined {
    const meta = this.#meta;
    meta.projection ??= this.#world
      ? WORLD
      : projectionOf(text, meta.step, this.#reading?.features.line);
    const { shape, looks } = meta.projection
      ? featureOf(text, meta.projection, this.#reading?.features.line)
      : { shape: undefined, looks: {} };
    this.sql("INSERT OR REPLACE INTO features VALUES (?, ?)", id, text);
    meta.count++;
    meta.size += text.length;
    if (!shape) return undefined;
    const form = FORMS.indexOf(shape.form);
    const edges = edgesOf(shape.rings);
    const { x, y, r, b } = edges;
    this.sql(
      "INSERT OR REPLACE INTO shapes VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      ...[id, form, x, y, r, b],
      Object.keys(looks).length ? JSON.stringify(looks) : null,
      pack(shape.rings),
    );
    for (const cell of this.#cells.of(edges)) this.sql("INSERT INTO cells VALUES (?, ?)", cell, id);
    meta.shown++;
    this.#counted(form, 1);
    const box = boxOfEdges(edges);
    meta.box = meta.box ? joined([meta.box, box]) : box;
    if (shape.form === "point") meta.dots = true;
    return box;
  }
  #counted(form: number, by: number): void {
    const { forms } = this.#meta;
    if (forms) this.#meta.forms = forms.map((n, i) => (i === form ? n + by : n));
  }
  #drop(id: number): Box | undefined {
    const meta = this.#meta;
    const [was] = this.sql("DELETE FROM features WHERE id = ? RETURNING length(text) AS size", id);
    if (!was) return undefined;
    meta.count--;
    meta.size -= was.size as number;
    const [edges] = this.sql("DELETE FROM shapes WHERE id = ? RETURNING x, y, r, b, form", id);
    if (!edges) return undefined;
    meta.shown--;
    this.#counted(edges.form as number, -1);
    for (const cell of this.#cells.of(edges as never))
      this.sql("DELETE FROM cells WHERE cell = ? AND id = ?", cell, id);
    return boxOfEdges(edges as never);
  }

  /** The file's text with all that changed here, after the feature `from`; `edits`: until which
   * change. */
  page(from = 0): { text: string; edits: number; next?: number } {
    const { head, tail, edits } = this.#meta;
    const texts: string[] = [];
    let [size, last] = [0, from];
    let over = false;
    while (!over && size <= PAGE) {
      const rows = this.sql(
        "SELECT id, text FROM features WHERE id > ? ORDER BY id LIMIT 200",
        last,
      );
      for (const { id, text } of rows) {
        texts.push(text as string);
        size += (text as string).length;
        last = id as number;
      }
      over = rows.length < 200;
    }
    const first = from === 0;
    const body = texts.length ? `${first ? "\n" : ",\n"}${texts.join(",\n")}` : "";
    const text = `${first ? head : ""}${body}${over ? `\n${tail.trim()}\n` : ""}`;
    return { text, edits, ...(!over && { next: last }) };
  }
  /** What was changed until `edits` is in the file now. */
  filed(edits: number, stamp: string): void {
    this.#state.put("stamp", stamp);
    if (edits === this.#meta.edits) {
      this.sql("DELETE FROM unsaved");
      delete this.#meta.due;
    } else {
      delete this.#meta.due;
      this.#unsaved();
    }
    this.#save();
  }
  /** How many characters there are to write; 0 when the file says all. */
  get toWrite(): number {
    return this.#meta.due ? Math.max(1, this.#meta.size) : 0;
  }

  // ---- the alarm ---------------------------------------------------------------------------------

  #wake(at: number): void {
    const { wakes } = this.#meta;
    if (wakes !== undefined && wakes <= at && wakes > Date.now() - LATEST) return;
    this.#meta.wakes = at;
    this.ctx.alarm.set(at);
  }
  #unsaved(): void {
    const now = Date.now();
    const first = this.#meta.due?.first ?? now;
    const later = Math.floor(this.#meta.size / EACH) * LATER;
    const at = Math.max(now, Math.min(now + QUIET + later, first + LATEST + 2 * later));
    this.#meta.due = { first, at, tries: 0 };
    this.#wake(at);
  }
  /** The tiles that were shown roughly and are to be made, each with its property. */
  #rough(): { name: string; tile: Tile; by: string }[] {
    return this.sql("SELECT name FROM rough").map(({ name }) => {
      const [z, x, y, ...by] = (name as string).split("/");
      return {
        name: name as string,
        tile: { z: Number(z), x: Number(x), y: Number(y) },
        by: by.join("/"),
      };
    });
  }
  /** Whether tiles with this property are kept still: others were asked for since, when not. */
  #isAsked = (by: string): boolean =>
    !by || this.#with.has(by) || !!this.sql("SELECT 1 FROM asked WHERE name = ?", by).length;
  /** The alarm came: makes far tiles for a while. `write`: the file is to be written. */
  async woken(until: number): Promise<{ made?: Answer; write: boolean }> {
    delete this.#meta.wakes;
    const { due } = this.#meta;
    const write = !!due && due.at <= Date.now();
    // again later, if nobody writes it
    if (write) {
      const later = Math.min(SELDOM, LATEST * 2 ** due.tries);
      this.#meta.due = { ...due, at: Date.now() + later, tries: due.tries + 1 };
    }
    const rough = this.#rough();
    // those first that somebody looks at, the nearest first
    let left = false;
    for (const { tile, by } of [
      ...rough.sort((a, b) => b.tile.z - a.tile.z),
      { tile: { z: 0, x: 0, y: 0 }, by: "" },
    ]) {
      left = !(await this.#ready(tile, by, until, this.#still()));
      if (left) break;
    }
    const over = this.#rough().filter(({ tile, by }) => this.#keptWith(by).has(tile));
    for (const { name } of over) this.sql("DELETE FROM rough WHERE name = ?", name);
    const made = [...new Set(over.map(({ tile }) => nameOfTile(tile)))];
    if (made.length) {
      this.#state.put("rev", this.rev + 1);
      this.#kept.tell(this.rev, made);
    }
    if (left) this.#wake(Date.now() + 20);
    const next = this.#meta.due;
    if (next) this.#wake(next.at);
    this.#save();
    return { write, ...(made.length && { made: this.#answer(made.length, made) }) };
  }

  // ---- finding -----------------------------------------------------------------------------------

  /** Those in the cell (z, x, y) that meet `edges`, the largest first; `from`: of this size at least;
   * `levels`: in cells of these levels only. */
  #rows(
    [z, x, y]: readonly [number, number, number],
    edges: Edges,
    most: number,
    from = 0,
    levels?: readonly [first: number, last: number],
    by = "",
  ): Row[] {
    const path = pathOf(by);
    const out = new Map<number, Row>();
    for (const [first, last] of this.#cells.ranges(z, x, y, levels)) {
      for (const row of this.sql(
        `SELECT s.*${path ? ", json_extract(f.text, ?) AS v" : ""}
         FROM cells c CROSS JOIN shapes s ON s.id = c.id
         ${path ? "CROSS JOIN features f ON f.id = c.id" : ""}
         WHERE c.cell >= ? AND c.cell < ? AND s.x <= ? AND s.r >= ? AND s.y <= ? AND s.b >= ?
         AND max(s.r - s.x, s.b - s.y) >= ? LIMIT ?`,
        ...(path ? [path] : []),
        ...[first, last, edges.r, edges.x, edges.b, edges.y, from, most - out.size],
      ) as Row[])
        out.set(row.id, row);
      if (out.size >= most) break;
    }
    return [...out.values()];
  }
  /** Those that meet `box`; `least`: what is smaller is left out, in units. */
  in(box: Box, most: number, least = 0): Row[] {
    const edges = edgesIn(box);
    const out = new Map<number, Row>();
    for (const cell of this.#cells.over(edges))
      for (const row of this.#rows(cell, edges, most, Math.round(least * FINE)))
        out.set(row.id, row);
    return [...out.values()].slice(0, most).sort(inOrder);
  }
  named(ids: readonly (string | number)[], by = ""): Row[] {
    const all = JSON.stringify(ids.map(Number).filter(Number.isSafeInteger));
    const path = pathOf(by);
    return this.sql(
      path
        ? `SELECT s.*, json_extract(f.text, ?) AS v FROM shapes s JOIN features f ON f.id = s.id
           WHERE s.id IN (SELECT value FROM json_each(?)) ORDER BY s.id`
        : "SELECT * FROM shapes WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id",
      ...(path ? [path, all] : [all]),
    ) as Row[];
  }

  /** The ids of those that lie in `box` whole, in order. With more than `most` some are missing, and
   * there are more than `most` still. */
  inside(box: Box, most: number): number[] {
    const edges = edgesIn(box);
    const out = new Set<number>();
    for (const [z, x, y] of this.#cells.over(edges))
      for (const [first, last] of this.#cells.ranges(z, x, y)) {
        for (const { id } of this.sql(
          `SELECT s.id FROM cells c CROSS JOIN shapes s ON s.id = c.id
           WHERE c.cell >= ? AND c.cell < ? AND s.x >= ? AND s.r <= ? AND s.y >= ? AND s.b <= ?
           LIMIT ?`,
          ...[first, last, edges.x, edges.r, edges.y, edges.b, 4 * most + 1],
        ))
          out.add(id as number);
        if (out.size > most) return [...out];
      }
    return [...out].sort((a, b) => a - b);
  }
  /** A feature as it is written. */
  text(id: number): string | null {
    const [row] = this.sql("SELECT text FROM features WHERE id = ?", id);
    return (row?.text as string | undefined) ?? null;
  }

  // ---- tiles -------------------------------------------------------------------------------------

  *#allKept(): Generator<Kept> {
    yield this.#kept;
    for (const { name } of this.sql("SELECT name FROM asked")) yield this.#keptWith(name as string);
  }
  /** The tiles that say the value of `by`. Those of a property that nobody asked for lately go. */
  #keptWith(by: string): Kept {
    if (!by) return this.#kept;
    const had = this.#with.get(by);
    if (had) return had;
    const [is] = this.sql("SELECT n FROM asked WHERE name = ?", by);
    const [last] = this.sql("SELECT coalesce(max(n), 0) AS n, max(used) AS used FROM asked");
    const n = (is?.n as number | undefined) ?? (last?.n as number) + 1;
    this.sql("INSERT OR REPLACE INTO asked VALUES (?, ?, ?)", by, n, Number(last?.used ?? 0) + 1);
    for (const old of this.sql(
      "SELECT name, n FROM asked ORDER BY used DESC LIMIT 9 OFFSET ?",
      WITH,
    )) {
      const its = this.#with.get(old.name as string);
      if (its) its.gone = true;
      this.#with.delete(old.name as string);
      this.sql(`DROP TABLE IF EXISTS tiles_${old.n}`);
      this.sql("DELETE FROM asked WHERE name = ?", old.name);
      // nor is anything made for it that nobody waits for
      for (const { name, by } of this.#rough())
        if (by === old.name) this.sql("DELETE FROM rough WHERE name = ?", name);
    }
    const kept = new Kept(this.sql, `tiles_${n}`);
    this.#with.set(by, kept);
    return kept;
  }

  /** Whether no shape changed since. */
  #still(): () => boolean {
    const { edits } = this.#meta;
    return () => edits === this.#meta.edits;
  }
  #isHeavy({ z, x, y }: Tile): boolean {
    if (z >= this.#cells.deep || this.#meta.shown <= MANY) return false;
    let count = 0;
    for (const [first, last] of this.#cells.ranges(z, x, y)) {
      const [its] = this.sql(
        "SELECT count(*) AS n FROM (SELECT 1 FROM cells WHERE cell >= ? AND cell < ? LIMIT ?)",
        ...[first, last, MANY + 1],
      );
      count += its?.n as number;
      if (count > MANY) return true;
    }
    return false;
  }
  /** Makes `tile` and all below it that are made of others, the deepest first; false when there is
   * no more time, somebody waits for a tile or a shape changed. One that is kept has all below it:
   * a change forgets those around it too. */
  async #ready(tile: Tile, by: string, until: number, still: () => boolean): Promise<boolean> {
    if (!this.#isAsked(by) || this.#keptWith(by).has(tile) || !this.#isHeavy(tile)) return true;
    for (const child of below(tile))
      if (!(await this.#ready(child, by, until, still))) return false;
    if (Date.now() > until || this.#waiting || !still()) return false;
    return !!(await this.#composed(tile, by, { left: Number.POSITIVE_INFINITY }, still));
  }

  /** Cut from the shapes; `roughly`: from the larger ones, and from some of the others all over. */
  #cut(tile: Tile, by: string, roughly = false): Uint8Array {
    const { z, x, y } = tile;
    const { deep } = this.#cells;
    const side = WIDE / 2 ** z;
    const over = side / 32;
    const edges = {
      ...{ x: x * side - over, y: y * side - over },
      ...{ r: (x + 1) * side + over, b: (y + 1) * side + over },
    };
    const rows = new Map<number, Row>();
    const take = (its: Row[]) => {
      for (const row of its) rows.set(row.id, row);
    };
    if (roughly) {
      const [n, d] = [16, 4];
      take(this.#rows([z, x, y], edges, MANY / 2, 0, [0, z + d - 1], by));
      for (let i = 0; i < n * n; i++) {
        const cell = [z + d, x * n + (i % n), y * n + Math.floor(i / n)] as const;
        take(this.#rows(cell, edges, Math.ceil(MANY / 2 / n / n), 0, [z + d, deep], by));
      }
    } else take(this.#rows([z, x, y], edges, Number.MAX_SAFE_INTEGER, 0, undefined, by));
    // a point near the edge is seen over it, and stands in a cell beside: one of an eighth of the
    // tile, as all points stand in the smallest cells
    if (this.#meta.dots && !roughly)
      for (const [cx, cy] of RIM) {
        const [l, t] = [x * 8 + cx, y * 8 + cy];
        if (l < 0 || t < 0 || l >= 8 * 2 ** z || t >= 8 * 2 ** z) continue;
        take(this.#rows([z + 3, l, t], edges, MANY, 0, [deep, deep], by));
      }
    const cutter = new Cutter(tile, { rough: roughly, plain: this.#world });
    for (const row of [...rows.values()].sort(inOrder)) cutter.add(seenOf(row));
    return cutter.bytes();
  }
  /** A tile made of the four below it; undefined when that is more work than `budget`, or when a
   * shape changed meanwhile. */
  async #composed(
    tile: Tile,
    by: string,
    budget: { left: number },
    still: () => boolean,
    kept = this.#keptWith(by),
  ): Promise<Uint8Array | undefined> {
    const cutter = new Cutter(tile, { plain: this.#world });
    const cutOff = new Set<string>();
    for (const [n, child] of below(tile).entries()) {
      let bytes = await kept.get(child);
      if (!bytes) {
        if (budget.left <= 0) return undefined;
        if (this.#isHeavy(child)) bytes = await this.#composed(child, by, budget, still, kept);
        else {
          budget.left--;
          bytes = this.#cut(child, by);
          if (!(await kept.put(child, bytes, still))) return undefined;
        }
      }
      if (!bytes) return undefined;
      for (const id of cutter.below(bytes, n % 2, n >> 1)) cutOff.add(id);
    }
    if (!still()) return undefined;
    for (const row of this.named([...cutOff], by)) cutter.add(seenOf(row));
    const bytes = cutter.bytes();
    return (await kept.put(tile, bytes, still)) ? bytes : undefined;
  }

  /** A tile. One far out that is not made yet is shown roughly, by its largest shapes, and told of
   * when it is made. `by`: each shape says the value it has of this property, as `v`. */
  async tile(tile: Tile, by = ""): Promise<Uint8Array> {
    this.#waiting++;
    try {
      return await this.#made(tile, pathOf(by) ? by : "");
    } finally {
      this.#waiting--;
    }
  }
  /** So many wait for a tile: what nobody waits for is made later. */
  #waiting = 0;
  async #made(tile: Tile, by: string): Promise<Uint8Array> {
    for (;;) {
      const kept = this.#keptWith(by);
      const had = await kept.get(tile);
      if (had) return had;
      const still = this.#still();
      if (!this.#isHeavy(tile)) {
        const bytes = this.#cut(tile, by);
        if (await kept.put(tile, bytes, still)) return bytes;
        continue;
      }
      const made = await this.#composed(tile, by, { left: AT_ONCE }, still);
      if (made) return made;
      if (!still()) continue;
      this.sql("INSERT OR IGNORE INTO rough VALUES (?)", nameOfTile(tile) + (by && `/${by}`));
      this.#wake(Date.now());
      this.#save();
      return this.#cut(tile, by, true);
    }
  }

  // ---- changes -----------------------------------------------------------------------------------

  /** The id of a feature that is made now. */
  next(): number {
    return this.#meta.next++;
  }
  /** Changes these features, as one change of `who`; nothing of what stays the same. To be called in
   * `whole`. */
  change(who: string, rows: readonly Changed[]): Answer {
    const real = rows.filter(({ before, after }) => before !== after);
    if (real.length) this.#remember(who, real);
    return this.#write(real);
  }

  /** Writes what changed, and forgets the tiles that showed it. */
  #write(rows: readonly Changed[]): Answer {
    if (!rows.length) return this.#answer(0, []);
    const places: Box[] = [];
    for (const { id, before, after } of rows) {
      const was = this.#drop(id);
      const is = after === null ? undefined : this.#put(id, after);
      this.#mine(id, before);
      if (after === null) this.sql("DELETE FROM unsaved WHERE id = ? AND filed IS NULL", id);
      // a point is seen around its place
      for (const box of [was, is]) if (box) places.push(box);
    }
    this.#meta.edits++;
    this.#state.put("rev", this.rev + 1);
    const names = new Set<string>();
    for (const kept of this.#allKept()) for (const name of kept.drop(places)) names.add(name);
    this.#kept.tell(this.rev, [...names]);
    this.#unsaved();
    return this.#answer(rows.length, [...names]);
  }
  #answer(changed: number, tiles: string[]): Answer {
    return { changed, rev: this.rev, tiles };
  }

  #remember(who: string, rows: readonly Changed[]): void {
    const forget = (which: string, ...values: unknown[]) => {
      const steps = `(SELECT n FROM steps WHERE ${which})`;
      this.sql(`DELETE FROM changes WHERE step IN ${steps}`, ...values);
      this.sql(`DELETE FROM steps WHERE ${which}`, ...values);
    };
    forget("who = ? AND undone = 1", who);
    const [{ n } = { n: 1 }] = this.sql("SELECT coalesce(max(n), 0) + 1 AS n FROM steps");
    this.sql("INSERT INTO steps VALUES (?, ?, 0)", n, who);
    for (const { id, before, after } of rows)
      this.sql("INSERT INTO changes VALUES (?, ?, ?, ?)", n, id, before, after);
    forget(
      "who = ? AND n <= (SELECT n FROM steps WHERE who = ? ORDER BY n DESC LIMIT 1 OFFSET ?)",
      ...[who, who, this.#undo],
    );
  }
  /** Takes back the last change of `who` that is still there, or makes the last one again. What
   * somebody changed since stays as it is. */
  undo(who: string, again = false): { ids: string[]; answer: Answer } {
    return this.whole(() => {
      for (;;) {
        const [step] = this.sql(
          again
            ? "SELECT n FROM steps WHERE who = ? AND undone = 1 ORDER BY n LIMIT 1"
            : "SELECT n FROM steps WHERE who = ? AND undone = 0 ORDER BY n DESC LIMIT 1",
          who,
        );
        if (!step) return { ids: [], answer: this.#answer(0, []) };
        const [is, back] = again ? ["before", "after"] : ["after", "before"];
        const rows = this.sql(
          `SELECT c.id, f.text AS before, c.${back} AS after
           FROM changes c LEFT JOIN features f ON f.id = c.id
           WHERE c.step = ? AND f.text IS c.${is}`,
          step.n,
        ) as unknown as Changed[];
        this.sql("UPDATE steps SET undone = ? WHERE n = ?", again ? 0 : 1, step.n);
        // others changed all of it since: the one before it is next
        if (!rows.length) continue;
        const ids = rows.filter((row) => row.after !== null).map((row) => String(row.id));
        return { ids, answer: this.#write(rows) };
      }
    });
  }
}

const inOrder = (a: Row, b: Row) => a.id - b.id;

/** Where a file is laid flat, by its first feature that has a place. */
function projectionOf(text: string, step: number, line?: number): Projection | undefined {
  const at = placeIn(text, line);
  return at && projectionAt(at, step);
}

/** The eighths around a tile, by their place from its left and its top. */
const RIM = Array.from(
  { length: 100 },
  (_, i) => [(i % 10) - 1, Math.floor(i / 10) - 1] as const,
).filter((at) => at.some((v) => v < 0 || v > 7));
const below = ({ z, x, y }: Tile): Tile[] => [
  { z: z + 1, x: 2 * x, y: 2 * y },
  { z: z + 1, x: 2 * x + 1, y: 2 * y },
  { z: z + 1, x: 2 * x, y: 2 * y + 1 },
  { z: z + 1, x: 2 * x + 1, y: 2 * y + 1 },
];
