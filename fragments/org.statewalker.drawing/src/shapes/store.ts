// A file of very many shapes in its instance of the server part. Its features stand in tables, each
// as it is written and as what is drawn of it, with the cells it lies in; what somebody works on is
// brought into a small scene (src/model/scene.ts), so a hand and the steps of a change are those of a
// drawing. The file is written again a while after a change, not with each.

import type { ServerContext } from "@statewalker/core.sdk";
import { MAX_UNDO, type Query, ROWS, type Step } from "../api.js";
import {
  type Drop,
  dropped,
  type Look,
  type Made,
  madeBy,
  type Press,
  partsIn,
  press,
  reachOf,
  selectedOf,
  type Taken,
} from "../hand.js";
import { Kept, type Sql, type Wronged } from "../kept.js";
import { runStep, Wrong } from "../model/edits.js";
import type { Grab, Keys } from "../model/gestures.js";
import { boundsOf } from "../model/kinds.js";
import { type Box, joined } from "../model/matrix.js";
import { type Node, Scene } from "../model/scene.js";
import { deal } from "../model/slots.js";
import { svgOf } from "../model/svg.js";
import { nameOfTile, type Tile } from "../model/tiles.js";
import { type Answer, type state, WrongStep } from "../store.js";
import { Cutter } from "./cut.js";
import { DOT, dotAt } from "./dot.js";
import {
  Features,
  featureOf,
  HEAD,
  type Looks,
  type Projection,
  placeIn,
  projectionAt,
  rewritten,
  TAIL,
  TooFar,
  Unread,
} from "./geojson.js";
import { type As, looksOf, nodeOf, originOf, refuse, shapeOf } from "./nodes.js";
import {
  boxOfEdges,
  cellsOf,
  cellsOver,
  DEEP,
  type Edges,
  edgesIn,
  edgesOf,
  FINE,
  FORMS,
  pack,
  rangesOf,
  type Shape,
  unpack,
  WIDE,
  within,
} from "./rings.js";

type Ctx = Pick<ServerContext<typeof state>, "storage" | "state" | "alarm">;

/** A tile with more shapes is made of the four below it. */
const MANY = 2000;
/** The most tiles cut for one that is asked for; with more to do it is shown roughly at first. */
const AT_ONCE = 2;
/** The most shapes that one change, a selection or a picture is about. */
export const MOST = 5000;
/** The most that a hand finds around it. */
const NEAR = 300;
/** The most meters, or numbers of the file, in a unit. */
const LARGEST = 1e9;
/** A text that is longer is not kept: a row has 2 MB. */
const LONG = 1_500_000;
/** The file is written so long after the last change, and after the first at the latest. */
const QUIET = 2000;
const LATEST = 20_000;
/** When nobody could write it, it is tried again so much later at the most. */
const SELDOM = 600_000;
/** What is sent at once of the file's text. */
const PAGE = 2_000_000;
/** An object whose props are longer is listed without them. */
const LONG_PROPS = 4000;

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

interface Row extends Record<string, unknown> {
  id: number;
  form: number;
  x: number;
  y: number;
  r: number;
  b: number;
  looks: string | null;
  data: ArrayBuffer;
}
const seenOf = (row: Row) => ({
  id: row.id,
  edges: row as Edges,
  shape: { form: FORMS[row.form], rings: unpack(row.data) } as Shape,
  looks: (row.looks ? JSON.parse(row.looks) : {}) as Looks,
});

const tooMany = () => new Wrong("too-many", { max: MOST });

/** What steps can do here, and not. */
function check(step: Step): void {
  if (["group", "ungroup", "order", "into"].includes(step.do))
    refuse(`a GeoJSON file has no groups, and no order to change: no "${step.do}"`);
  if (step.do === "create" && step.parent) refuse("a GeoJSON file has no groups");
  if (step.do === "set" && (step.hidden !== undefined || step.locked !== undefined))
    refuse("in a GeoJSON file nothing is hidden or locked");
  if ("style" in step && step.style?.dash?.length) refuse("a GeoJSON file has no dashed lines");
}

export class Shapes {
  readonly #sql: Sql;
  readonly #kept: Kept;
  #meta: Meta;
  /** The file that is being read. */
  #reading: { features: Features; at: number; carried: Map<string, string | null> } | undefined;
  /** How large points are where a hand works, in units. */
  #dot = DOT;

  constructor(readonly ctx: Ctx) {
    this.#sql = (query, ...values) => ctx.storage.sql.exec(query, ...values).toArray();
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
      "steps (n INTEGER PRIMARY KEY, who TEXT, undone INTEGER)",
      "changes (step INTEGER, id INTEGER, before TEXT, after TEXT, PRIMARY KEY (step, id))",
    ])
      this.#sql(`CREATE TABLE IF NOT EXISTS ${table}`);
    this.#kept = new Kept(this.#sql);
    this.#meta = ctx.state.get("shapes") ?? { ...EMPTY };
  }

  /** Keeps what `work` made known of the shapes; nothing when it fails. */
  #whole<T>(work: () => T): T {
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
    this.ctx.state.put("shapes", this.#meta);
  }

  get rev(): number {
    return this.ctx.state.get("rev");
  }
  readonly slots = 1;
  get recent(): readonly Wronged[] {
    return this.#kept.recent;
  }
  get box(): Box | undefined {
    return this.#meta.box;
  }
  get problem() {
    return this.#meta.problem;
  }

  // ---- the file ----------------------------------------------------------------------------------

  /** Another file comes, piece by piece. What was changed here and is not in the file yet is put
   * into that one too, feature by feature. */
  begin(step = 1): void {
    this.#whole(() => {
      if (!this.#meta.reading)
        this.#sql(
          "INSERT INTO carried SELECT u.filed, f.text FROM unsaved u LEFT JOIN features f ON f.id = u.id",
        );
      for (const table of [
        ...["shapes", "features", "cells", "unsaved", "rough", "steps", "changes"],
      ])
        this.#sql(`DELETE FROM ${table}`);
      this.#kept.forget();
      const { edits, wakes } = this.#meta;
      this.#meta = { ...EMPTY, step, reading: true, edits: edits + 1, ...(wakes && { wakes }) };
      this.ctx.state.put("stamp", null);
    });
    const carried = this.#sql("SELECT filed, text FROM carried WHERE filed IS NOT NULL");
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
      for (const { text } of this.#sql("SELECT text FROM carried WHERE filed IS NULL"))
        if (text) {
          this.#take(text as string);
          this.#mine(this.#meta.next - 1, null);
        }
      this.#sql("DELETE FROM carried");
      const { head, tail } = reading.features;
      Object.assign(this.#meta, { head, tail });
      this.#over(stamp);
      if (this.#sql("SELECT 1 FROM unsaved LIMIT 1").length) this.#unsaved();
      if (this.#isHeavy({ z: 0, x: 0, y: 0 })) this.#wake(Date.now());
    });
  }
  #over(stamp: string): void {
    this.#reading = undefined;
    delete this.#meta.reading;
    this.ctx.state.put("stamp", stamp);
    this.ctx.state.put("rev", this.rev + 1);
  }
  #again(step: number): { again: true } {
    this.begin(step);
    return { again: true };
  }
  #reads(work: () => void): { again?: true } {
    try {
      this.#whole(work);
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
    this.#whole(() => {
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
    this.#sql("INSERT OR IGNORE INTO unsaved VALUES (?, ?)", id, filed);
  }

  /** Writes a feature as it is and as it is drawn; answers where it is. */
  #put(id: number, text: string): Box | undefined {
    const meta = this.#meta;
    meta.projection ??= projectionOf(text, meta.step, this.#reading?.features.line);
    const { shape, looks } = meta.projection
      ? featureOf(text, meta.projection, this.#reading?.features.line)
      : { shape: undefined, looks: {} };
    this.#sql("INSERT OR REPLACE INTO features VALUES (?, ?)", id, text);
    meta.count++;
    meta.size += text.length;
    if (!shape) return undefined;
    const edges = edgesOf(shape.rings);
    const { x, y, r, b } = edges;
    this.#sql(
      "INSERT OR REPLACE INTO shapes VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      ...[id, FORMS.indexOf(shape.form), x, y, r, b],
      Object.keys(looks).length ? JSON.stringify(looks) : null,
      pack(shape.rings),
    );
    for (const cell of cellsOf(edges)) this.#sql("INSERT INTO cells VALUES (?, ?)", cell, id);
    meta.shown++;
    const box = boxOfEdges(edges);
    meta.box = meta.box ? joined([meta.box, box]) : box;
    if (shape.form === "point") meta.dots = true;
    return box;
  }
  #drop(id: number): Box | undefined {
    const meta = this.#meta;
    const [was] = this.#sql("DELETE FROM features WHERE id = ? RETURNING length(text) AS size", id);
    if (!was) return undefined;
    meta.count--;
    meta.size -= was.size as number;
    const [edges] = this.#sql("DELETE FROM shapes WHERE id = ? RETURNING x, y, r, b", id);
    if (!edges) return undefined;
    meta.shown--;
    for (const cell of cellsOf(edges as never))
      this.#sql("DELETE FROM cells WHERE cell = ? AND id = ?", cell, id);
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
      const rows = this.#sql(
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
    this.ctx.state.put("stamp", stamp);
    if (edits === this.#meta.edits) {
      this.#sql("DELETE FROM unsaved");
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
    const at = Math.max(now, Math.min(now + QUIET, first + LATEST));
    this.#meta.due = { first, at, tries: 0 };
    this.#wake(at);
  }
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
    const rough = this.#sql("SELECT name FROM rough").map(({ name }) => {
      const [z, x, y] = (name as string).split("/").map(Number);
      return { z, x, y } as Tile;
    });
    // those first that somebody looks at, the nearest first
    let left = false;
    for (const tile of [...rough.sort((a, b) => b.z - a.z), { z: 0, x: 0, y: 0 }]) {
      left = !(await this.#ready(tile, until, this.#still()));
      if (left) break;
    }
    const made = rough.filter(this.#kept.has).map(nameOfTile);
    for (const name of made) this.#sql("DELETE FROM rough WHERE name = ?", name);
    if (made.length) {
      this.ctx.state.put("rev", this.rev + 1);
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
  ): Row[] {
    const out = new Map<number, Row>();
    for (const [first, last] of rangesOf(z, x, y, levels)) {
      for (const row of this.#sql(
        `SELECT s.* FROM cells c CROSS JOIN shapes s ON s.id = c.id
         WHERE c.cell >= ? AND c.cell < ? AND s.x <= ? AND s.r >= ? AND s.y <= ? AND s.b >= ?
         AND max(s.r - s.x, s.b - s.y) >= ? LIMIT ?`,
        ...[first, last, edges.r, edges.x, edges.b, edges.y, from, most - out.size],
      ) as Row[])
        out.set(row.id, row);
      if (out.size >= most) break;
    }
    return [...out.values()];
  }
  /** Those that meet `box`; `least`: what is smaller is left out, in units. */
  #in(box: Box, most: number, least = 0): Row[] {
    const edges = edgesIn(box);
    const out = new Map<number, Row>();
    for (const cell of cellsOver(edges))
      for (const row of this.#rows(cell, edges, most, Math.round(least * FINE)))
        out.set(row.id, row);
    return [...out.values()].slice(0, most).sort(inOrder);
  }
  #named(ids: readonly (string | number)[]): Row[] {
    const all = ids.map(Number).filter(Number.isSafeInteger);
    return this.#sql(
      "SELECT * FROM shapes WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id",
      JSON.stringify(all),
    ) as Row[];
  }
  /** A scene of these shapes alone. */
  #scene(rows: Iterable<Row>, as?: As): Scene {
    const scene = new Scene();
    for (const row of rows) scene.bring(nodeOf(seenOf(row), as));
    return scene;
  }
  /** What a hand works with: those selected, those at its place, and the larger ones around. */
  #around({ ids, at, zoom, seen }: Pick<Press, "ids" | "at" | "zoom" | "seen">) {
    this.#dot = dotAt(zoom) / zoom;
    const by = 4 / zoom + this.#dot / 2;
    const scene = this.#scene(
      [
        ...this.#named(ids.slice(0, MOST)),
        ...this.#in({ x: at.x - by, y: at.y - by, w: 2 * by, h: 2 * by }, NEAR),
        ...this.#in(seen, NEAR, 8 / zoom),
      ],
      { zoom },
    );
    return { scene, dealt: deal(scene) };
  }

  // ---- tiles -------------------------------------------------------------------------------------

  /** Whether no shape changed since. */
  #still(): () => boolean {
    const { edits } = this.#meta;
    return () => edits === this.#meta.edits;
  }
  #isHeavy({ z, x, y }: Tile): boolean {
    if (z >= DEEP || this.#meta.shown <= MANY) return false;
    let count = 0;
    for (const [first, last] of rangesOf(z, x, y)) {
      const [its] = this.#sql(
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
  async #ready(tile: Tile, until: number, still: () => boolean): Promise<boolean> {
    if (this.#kept.has(tile) || !this.#isHeavy(tile)) return true;
    for (const child of below(tile)) if (!(await this.#ready(child, until, still))) return false;
    if (Date.now() > until || this.#waiting || !still()) return false;
    return !!(await this.#composed(tile, { left: Number.POSITIVE_INFINITY }, still));
  }

  /** Cut from the shapes; `roughly`: from the larger ones, and from some of the others all over. */
  #cut(tile: Tile, roughly = false): Uint8Array {
    const { z, x, y } = tile;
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
      take(this.#rows([z, x, y], edges, MANY / 2, 0, [0, z + d - 1]));
      for (let i = 0; i < n * n; i++) {
        const cell = [z + d, x * n + (i % n), y * n + Math.floor(i / n)] as const;
        take(this.#rows(cell, edges, Math.ceil(MANY / 2 / n / n), 0, [z + d, DEEP]));
      }
    } else take(this.#rows([z, x, y], edges, Number.MAX_SAFE_INTEGER));
    // a point near the edge is seen over it, and stands in a cell beside: one of an eighth of the
    // tile, as all points stand in the smallest cells
    if (this.#meta.dots && !roughly)
      for (const [cx, cy] of RIM) {
        const [l, t] = [x * 8 + cx, y * 8 + cy];
        if (l < 0 || t < 0 || l >= 8 * 2 ** z || t >= 8 * 2 ** z) continue;
        take(this.#rows([z + 3, l, t], edges, MANY, 0, [DEEP, DEEP]));
      }
    const cutter = new Cutter(tile, roughly);
    for (const row of [...rows.values()].sort(inOrder)) cutter.add(seenOf(row));
    return cutter.bytes();
  }
  /** A tile made of the four below it; undefined when that is more work than `budget`, or when a
   * shape changed meanwhile. */
  async #composed(
    tile: Tile,
    budget: { left: number },
    still: () => boolean,
  ): Promise<Uint8Array | undefined> {
    const cutter = new Cutter(tile);
    const cutOff = new Set<string>();
    for (const [n, child] of below(tile).entries()) {
      let bytes = await this.#kept.get(child);
      if (!bytes) {
        if (budget.left <= 0) return undefined;
        if (this.#isHeavy(child)) bytes = await this.#composed(child, budget, still);
        else {
          budget.left--;
          bytes = this.#cut(child);
          if (!(await this.#kept.put(child, bytes, still))) return undefined;
        }
      }
      if (!bytes) return undefined;
      for (const id of cutter.below(bytes, n % 2, n >> 1)) cutOff.add(id);
    }
    if (!still()) return undefined;
    for (const row of this.#named([...cutOff])) cutter.add(seenOf(row));
    const bytes = cutter.bytes();
    return (await this.#kept.put(tile, bytes, still)) ? bytes : undefined;
  }

  /** A tile. One far out that is not made yet is shown roughly, by its largest shapes, and told of
   * when it is made. */
  async tile(tile: Tile): Promise<Uint8Array> {
    this.#waiting++;
    try {
      return await this.#made(tile);
    } finally {
      this.#waiting--;
    }
  }
  /** So many wait for a tile: what nobody waits for is made later. */
  #waiting = 0;
  async #made(tile: Tile): Promise<Uint8Array> {
    for (;;) {
      const had = await this.#kept.get(tile);
      if (had) return had;
      const still = this.#still();
      if (!this.#isHeavy(tile)) {
        const bytes = this.#cut(tile);
        if (await this.#kept.put(tile, bytes, still)) return bytes;
        continue;
      }
      const made = await this.#composed(tile, { left: AT_ONCE }, still);
      if (made) return made;
      if (!still()) continue;
      this.#sql("INSERT OR IGNORE INTO rough VALUES (?)", nameOfTile(tile));
      this.#wake(Date.now());
      this.#save();
      return this.#cut(tile, true);
    }
  }

  // ---- changes -----------------------------------------------------------------------------------

  /** Brings into `scene` what a step is about. */
  #bring(scene: Scene, step: Step): void {
    check(step);
    const bring = (rows: Row[]) => {
      if (scene.nodes.size + rows.length > MOST) throw tooMany();
      for (const row of rows) scene.bring(nodeOf(seenOf(row), { dot: this.#dot }));
    };
    const named = [
      ...("ids" in step ? (step.ids ?? []) : []),
      ...(step.do === "cut" ? [step.by] : []),
      ...(step.do === "fit" ? [step.id] : []),
    ];
    // one that is gone in this change stays so
    const fresh = (id: string | number) => !this.#seen.has(String(id));
    const bringing = named.filter(fresh);
    if (bringing.length > MOST) throw tooMany();
    bring(this.#named(bringing));
    for (const id of named) this.#seen.add(id);
    if (step.do !== "cut" || step.ids) return;
    const knife = scene.get(step.by);
    const box = knife && boundsOf(knife, scene);
    if (!box) return;
    const under = this.#in(box, MOST + 1).filter((row) => fresh(row.id));
    bring(under);
    for (const { id } of under) this.#seen.add(String(id));
  }
  #seen = new Set<string>();

  #text(id: number): string | null {
    const [row] = this.#sql("SELECT text FROM features WHERE id = ?", id);
    return (row?.text as string | undefined) ?? null;
  }
  /** The feature that `after` is; `before` is absent for one that was made, as a copy or anew. */
  #written(after: Node, before: Node | undefined, projection: Projection): string {
    const from = originOf(before ?? after);
    const placed = before && before.props === after.props && before.m.join() === after.m.join();
    const shape = placed && from ? from.shape : shapeOf(after, from?.shape);
    const { x, y, r, b } = edgesOf(shape.rings);
    // written in degrees and read again it may be a little elsewhere
    if (!within({ x: x - FINE, y: y - FINE, r: r + FINE, b: b + FINE }))
      refuse("it would be too far from the others");
    const text = rewritten(
      (from && this.#text(from.id)) ?? undefined,
      {
        form: shape.form,
        looks: looksOf(after, shape, from?.looks ?? {}),
        ...(!placed && { shape }),
        ...(!before && { other: true }),
      },
      projection,
    );
    if (text.length > LONG) refuse("the shape is too long");
    return text;
  }

  /** Makes `steps`, all or none, as one change of `who`. */
  edit(who: string, steps: readonly Step[]): { ids: string[][]; answer: Answer } {
    const ids: string[][] = [];
    const scene = new Scene();
    this.#seen.clear();
    let now = 0;
    try {
      return this.#whole(() => {
        const changes = scene.change(() => {
          for (const step of steps) {
            now++;
            this.#bring(scene, step);
            ids.push(runStep(scene, step));
          }
        });
        const meta = this.#meta;
        meta.projection ??= projectionAt([0, 0], meta.step);
        const { projection } = meta;
        const names = new Map<string, string>();
        const rows: Changed[] = [];
        for (const { id, before, after } of changes) {
          const number = before ? Number(id) : meta.next++;
          if (!before) names.set(id, String(number));
          const was = before ? this.#text(number) : null;
          const text = after ? this.#written(after, before, projection) : null;
          if (text !== was) rows.push({ id: number, before: was, after: text });
        }
        if (rows.length) this.#remember(who, rows);
        return {
          ids: ids.map((its) => its.map((id) => names.get(id) ?? id)),
          answer: this.#write(rows),
        };
      });
    } catch (e) {
      throw e instanceof Wrong ? new WrongStep(Math.max(1, now), e) : e;
    } finally {
      this.#dot = DOT;
    }
  }

  /** Writes what changed, and forgets the tiles that showed it. */
  #write(rows: readonly Changed[]): Answer {
    if (!rows.length) return this.#answer(0, []);
    const places: Box[] = [];
    for (const { id, before, after } of rows) {
      const was = this.#drop(id);
      const is = after === null ? undefined : this.#put(id, after);
      this.#mine(id, before);
      if (after === null) this.#sql("DELETE FROM unsaved WHERE id = ? AND filed IS NULL", id);
      // a point is seen around its place
      for (const box of [was, is]) if (box) places.push(box);
    }
    this.#meta.edits++;
    this.ctx.state.put("rev", this.rev + 1);
    const names = this.#kept.drop(places);
    this.#kept.tell(this.rev, names);
    this.#unsaved();
    return this.#answer(rows.length, names);
  }
  #answer(changed: number, tiles: string[]): Answer {
    return { changed, rev: this.rev, slots: this.slots, tiles };
  }

  #remember(who: string, rows: readonly Changed[]): void {
    const forget = (which: string, ...values: unknown[]) => {
      const steps = `(SELECT n FROM steps WHERE ${which})`;
      this.#sql(`DELETE FROM changes WHERE step IN ${steps}`, ...values);
      this.#sql(`DELETE FROM steps WHERE ${which}`, ...values);
    };
    forget("who = ? AND undone = 1", who);
    const [{ n } = { n: 1 }] = this.#sql("SELECT coalesce(max(n), 0) + 1 AS n FROM steps");
    this.#sql("INSERT INTO steps VALUES (?, ?, 0)", n, who);
    for (const { id, before, after } of rows)
      this.#sql("INSERT INTO changes VALUES (?, ?, ?, ?)", n, id, before, after);
    forget(
      "who = ? AND n <= (SELECT n FROM steps WHERE who = ? ORDER BY n DESC LIMIT 1 OFFSET ?)",
      ...[who, who, MAX_UNDO],
    );
  }
  /** Takes back the last change of `who` that is still there, or makes the last one again. What
   * somebody changed since stays as it is. */
  undo(who: string, again = false): { ids: string[]; answer: Answer } {
    return this.#whole(() => {
      for (;;) {
        const [step] = this.#sql(
          again
            ? "SELECT n FROM steps WHERE who = ? AND undone = 1 ORDER BY n LIMIT 1"
            : "SELECT n FROM steps WHERE who = ? AND undone = 0 ORDER BY n DESC LIMIT 1",
          who,
        );
        if (!step) return { ids: [], answer: this.#answer(0, []) };
        const [is, back] = again ? ["before", "after"] : ["after", "before"];
        const rows = this.#sql(
          `SELECT c.id, f.text AS before, c.${back} AS after
           FROM changes c LEFT JOIN features f ON f.id = c.id
           WHERE c.step = ? AND f.text IS c.${is}`,
          step.n,
        ) as unknown as Changed[];
        this.#sql("UPDATE steps SET undone = ? WHERE n = ?", again ? 0 : 1, step.n);
        // others changed all of it since: the one before it is next
        if (!rows.length) continue;
        const ids = rows.filter((row) => row.after !== null).map((row) => String(row.id));
        return { ids, answer: this.#write(rows) };
      }
    });
  }

  // ---- what is asked -----------------------------------------------------------------------------

  /** What makes something that a page drew by itself (src/hand.ts). */
  made = (what: Made): Step | undefined => madeBy(new Scene(), what);

  press(on: Press): Taken {
    const { scene, dealt } = this.#around(on);
    const { lifted, ...its } = press(scene, dealt, on);
    if (!lifted) return its;
    // all are in the one slot that the tiles have
    const moving = lifted.moving.map((m) => ({ ...m, slot: 0 }));
    return { ...its, lifted: { ...lifted, moving } };
  }
  reach(grab: Grab, keys: Keys) {
    const { scene, dealt } = this.#around(grab);
    return reachOf(scene, dealt, grab, keys);
  }
  /** The steps of a hand that lets go. */
  dropped(drop: Drop): Step[] {
    const { scene, dealt } = this.#around(drop.grab);
    return dropped(scene, dealt, drop);
  }
  /** What is selected; of what there is, only that is listed. */
  look(ids: readonly string[]): Look {
    const rows = this.#named(ids.slice(0, MOST));
    const scene = this.#scene(rows);
    const { parts } = partsIn(scene);
    return {
      rev: this.rev,
      selected: selectedOf(scene, ids),
      list: { parts, more: this.#meta.shown > parts.length },
    };
  }
  within(box: Box): string[] {
    const edges = edgesIn(box);
    const out = new Set<number>();
    for (const [z, x, y] of cellsOver(edges))
      for (const [first, last] of rangesOf(z, x, y)) {
        for (const { id } of this.#sql(
          `SELECT s.id FROM cells c CROSS JOIN shapes s ON s.id = c.id
           WHERE c.cell >= ? AND c.cell < ? AND s.x >= ? AND s.r <= ? AND s.y >= ? AND s.b <= ?
           LIMIT ?`,
          ...[first, last, edges.x, edges.r, edges.y, edges.b, 4 * MOST + 1],
        ))
          out.add(id as number);
        if (out.size > MOST) throw new WrongStep(1, tooMany());
      }
    return [...out].sort((a, b) => a - b).map(String);
  }
  rubbed = (): string[] => [];
  enter = (): undefined => undefined;

  svg(): string {
    if (this.#meta.shown > MOST) throw new WrongStep(1, tooMany());
    return svgOf(this.#scene(this.#sql("SELECT * FROM shapes ORDER BY id") as Row[]));
  }

  list({ ids, box, from = 0, rows = ROWS }: Query) {
    let its: Row[];
    let total: number;
    if (ids || box) {
      let all = ids ? this.#named(ids) : this.#in(box as Box, MOST + 1);
      if (all.length > MOST) throw new WrongStep(1, tooMany());
      if (ids && box) {
        const { x, y, r, b } = edgesIn(box);
        all = all.filter((row) => row.x <= r && row.r >= x && row.y <= b && row.b >= y);
      }
      total = all.length;
      its = all.slice(from, from + rows);
    } else {
      total = this.#meta.shown;
      its = this.#sql("SELECT * FROM shapes ORDER BY id LIMIT ? OFFSET ?", rows, from) as Row[];
    }
    const all = this.box;
    return {
      total,
      ...(all && { box: all }),
      objects: its.map((row) => {
        const object = nodeOf(seenOf(row));
        const long = !ids && JSON.stringify(object.props).length > LONG_PROPS;
        return {
          object: long ? { ...object, props: {} } : object,
          box: boxOfEdges(row),
          ...(long && { cut: true }),
        };
      }),
    };
  }
}

interface Changed {
  id: number;
  before: string | null;
  after: string | null;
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
