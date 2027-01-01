// A drawing in its instance of the server part: its objects by their lines, what each person can take
// back, and the tiles that were asked for. The file is what counts: what somebody else wrote into it
// is taken over, object by object.

import type { ServerContext } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { MAX_UNDO, type Query, ROWS, type Step } from "./api.js";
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
  rubbed,
  selectedOf,
} from "./hand.js";
import { reversed, takeBack } from "./model/back.js";
import { runStep, Wrong } from "./model/edits.js";
import { FRAME, type Frame, nodeOf, type Read, written } from "./model/file.js";
import type { Grab, Keys } from "./model/gestures.js";
import { boundsOf } from "./model/kinds.js";
import { type Box, joined, type Point } from "./model/matrix.js";
import { pick, taken, within } from "./model/pick.js";
import { type Change, type Node, Scene } from "./model/scene.js";
import { type Dealt, deal, differing } from "./model/slots.js";
import { svgOf } from "./model/svg.js";
import { cut, nameOfTile, type Tile, tilesOver } from "./model/tiles.js";

/** Its stored values, beside its tables. */
export const state = {
  /** In the main instance: the key of each drawing's own instance by its file, and back. */
  keys: s.map(s.string()),
  files: s.map(s.string()),
  /** In a drawing's: how its file was when it was read or written last. */
  stamp: s.nullable(s.string(), { default: null }),
  frame: s.json<Frame>({ type: "object" }, { default: FRAME }),
  rev: s.integer({ default: 0 }),
};
export type Ctx = ServerContext<typeof state>;

/** The most of a stored value's text in one statement: a Durable Object takes 2 MB. */
const BATCH = 500_000;
/** So many of the last changes are remembered by the tiles they made wrong. */
const RECENT = 20;
/** And the most tiles that are told of them: with more, all are asked for anew. */
const TOLD = 2000;
/** An object whose props are longer is listed without them. */
const LONG = 4000;

export interface Answer {
  changed: number;
  rev: number;
  slots: number;
  tiles: string[];
}

/** A change, by the tiles that it made wrong. */
export interface Wronged {
  rev: number;
  tiles: string[];
}

interface Row extends Record<string, unknown> {
  id: string;
  /** Its place among the lines of the file. */
  line: number;
  /** Its line; null for one that was removed and that the file still has. */
  text: string | null;
  /** Its line in the file as it was read or written last; null for one that is not there yet. */
  filed: string | null;
}

/** `rows` in groups whose texts are short enough for one statement. */
function* batches<T>(rows: readonly T[]): Generator<string> {
  let [now, size] = [[] as string[], 0];
  for (const row of rows) {
    const text = JSON.stringify(row);
    if (size && size + text.length > BATCH) {
      yield `[${now.join(",")}]`;
      [now, size] = [[], 0];
    }
    now.push(text);
    size += text.length;
  }
  if (size) yield `[${now.join(",")}]`;
}

const packed = async (bytes: Uint8Array, by: CompressionStream | DecompressionStream) =>
  new Uint8Array(
    await new Response(
      new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(by),
    ).arrayBuffer(),
  );

export class Store {
  #scene: Scene;
  #dealt: Dealt;
  /** The tiles that are kept, by zoom: "x/y". */
  #kept = new Map<number, Set<string>>();
  #recent: Wronged[] = [];
  readonly #sql: (query: string, ...values: unknown[]) => Record<string, unknown>[];

  constructor(readonly ctx: Pick<Ctx, "storage" | "state">) {
    this.#sql = (query, ...values) => ctx.storage.sql.exec(query, ...values).toArray();
    for (const table of [
      "objects (id TEXT PRIMARY KEY, line INTEGER, text TEXT, filed TEXT, rev INTEGER)",
      "tiles (z INTEGER, x INTEGER, y INTEGER, data BLOB, PRIMARY KEY (z, x, y))",
      "steps (n INTEGER PRIMARY KEY, who TEXT, undone INTEGER)",
      "changes (step INTEGER, id TEXT, line INTEGER, before TEXT, after TEXT, PRIMARY KEY (step, id))",
    ])
      this.#sql(`CREATE TABLE IF NOT EXISTS ${table}`);
    this.#scene = this.#load();
    this.#dealt = deal(this.#scene);
    for (const { z, x, y } of this.#sql("SELECT z, x, y FROM tiles"))
      this.#keep({ z, x, y } as never);
  }

  #load(): Scene {
    const rows = this.#sql("SELECT text FROM objects WHERE text IS NOT NULL");
    return new Scene(rows.map(({ text }) => nodeOf(text as string)));
  }
  #keep({ z, x, y }: Tile): void {
    const its = this.#kept.get(z) ?? new Set();
    this.#kept.set(z, its);
    its.add(`${x}/${y}`);
  }

  get rev(): number {
    return this.ctx.state.get("rev");
  }
  get slots(): number {
    return this.#dealt.count;
  }
  /** The last changes, each one later than the one before: a page that has seen the change before
   * the first of them needs only these tiles anew. */
  get recent(): readonly Wronged[] {
    let room = TOLD;
    const from = this.#recent.findLastIndex(({ tiles }) => {
      room -= tiles.length;
      return room < 0;
    });
    return this.#recent.slice(from + 1);
  }
  get box(): Box | undefined {
    const boxes = this.#scene
      .children(null)
      .filter((n) => !n.hidden)
      .map((n) => boundsOf(n, this.#scene))
      .filter((b) => b !== undefined);
    return boxes.length ? joined(boxes) : undefined;
  }

  // ---- the file --------------------------------------------------------------------------------

  /** Takes over what the file says now. An object that it has as before stays as it is here. */
  take({ frame, lines }: Read, stamp: string): Answer {
    const were = new Map(
      (this.#sql("SELECT id, line, text, filed FROM objects") as Row[]).map((r) => [r.id, r]),
    );
    const rows: Row[] = [];
    const scene = new Map(this.#scene.nodes);
    let changed = 0;
    let line = 0;
    for (const [id, filed] of lines) {
      const was = were.get(id);
      were.delete(id);
      const text = was && was.filed === filed ? was.text : filed;
      if (text === null) scene.delete(id);
      else if (!was || was.text !== text) scene.set(id, nodeOf(text));
      if (text !== (was?.text ?? null)) changed++;
      if (!was || was.line !== line || was.text !== text || was.filed !== filed)
        rows.push({ id, line, text, filed });
      line++;
    }
    const gone: string[] = [];
    for (const was of were.values()) {
      // what is not in the file any more goes, unless it was changed here since
      if (was.text === null || was.text === was.filed) {
        gone.push(was.id);
        if (was.text !== null) changed++;
        scene.delete(was.id);
      } else rows.push({ ...was, line: line++, filed: null });
    }
    const { state } = this.ctx;
    for (const batch of batches(gone))
      this.#sql("DELETE FROM objects WHERE id IN (SELECT value FROM json_each(?))", batch);
    this.#write(rows, this.rev + 1);
    state.put("frame", frame);
    state.put("stamp", stamp);
    if (!changed) return this.#answer(0, []);
    return this.#now(changed, new Scene(scene.values()));
  }

  /** The file's text with all that changed here, and until which change that is. */
  text(): { text: string; rev: number } {
    const rows = this.#sql("SELECT text FROM objects WHERE text IS NOT NULL ORDER BY line, id");
    const lines = rows.map((r) => r.text as string);
    return { text: written(this.ctx.state.get("frame"), lines), rev: this.rev };
  }
  /** That text is in the file now. */
  filed(rev: number, stamp: string): void {
    this.#sql("DELETE FROM objects WHERE text IS NULL AND rev <= ?", rev);
    this.#sql("UPDATE objects SET filed = text WHERE rev <= ? AND filed IS NOT text", rev);
    this.ctx.state.put("stamp", stamp);
  }

  #write(rows: readonly Row[], rev: number): void {
    for (const batch of batches(rows.map((r) => [r.id, r.line, r.text, r.filed])))
      this.#sql(
        `INSERT OR REPLACE INTO objects (id, line, text, filed, rev)
         SELECT value->>0, value->>1, value->>2, value->>3, ? FROM json_each(?)`,
        rev,
        batch,
      );
  }

  // ---- changes ---------------------------------------------------------------------------------

  /** Makes `steps`, all or none, as one change of `who`. */
  edit(who: string, steps: readonly Step[]): { ids: string[][]; answer: Answer } {
    const ids: string[][] = [];
    const changes = this.#scene.change(() => {
      for (const [i, step] of steps.entries())
        try {
          ids.push(runStep(this.#scene, step));
        } catch (e) {
          throw e instanceof Wrong ? new WrongStep(i + 1, e) : e;
        }
    });
    const lines = this.#record(changes);
    if (changes.length) this.#remember(who, changes, lines);
    return { ids, answer: changes.length ? this.#now(changes.length) : this.#answer(0, []) };
  }

  /** Takes back the last change of `who` that is still there, or makes the last one again. */
  undo(who: string, again = false): { ids: string[]; answer: Answer } {
    for (;;) {
      const [step] = this.#sql(
        again
          ? "SELECT n FROM steps WHERE who = ? AND undone = 1 ORDER BY n LIMIT 1"
          : "SELECT n FROM steps WHERE who = ? AND undone = 0 ORDER BY n DESC LIMIT 1",
        who,
      );
      if (!step) return { ids: [], answer: this.#answer(0, []) };
      const rows = this.#sql("SELECT id, line, before, after FROM changes WHERE step = ?", step.n);
      const all = rows.map(
        ({ id, before, after }): Change => ({
          id: id as string,
          ...(before !== null && { before: JSON.parse(before as string) as Node }),
          ...(after !== null && { after: JSON.parse(after as string) as Node }),
        }),
      );
      const changes = this.#scene.change(() => takeBack(this.#scene, again ? reversed(all) : all));
      this.#sql("UPDATE steps SET undone = ? WHERE n = ?", again ? 0 : 1, step.n);
      // others changed all of it since: the one before it is next
      if (!changes.length) continue;
      this.#record(changes, new Map(rows.map((r) => [r.id as string, r.line as number])));
      const ids = changes.filter((c) => c.after).map((c) => c.id);
      return { ids, answer: this.#now(changes.length) };
    }
  }

  /** Writes the lines of what changed; answers the place of each. One that comes back takes its
   * own, which `places` knows. */
  #record(changes: readonly Change[], places = new Map<string, number>()): Map<string, number> {
    const lines = new Map<string, number>();
    const rows: Row[] = [];
    const gone: string[] = [];
    const asked = JSON.stringify(changes.map((c) => c.id));
    const were = new Map(
      (
        this.#sql(
          "SELECT id, line, text, filed FROM objects WHERE id IN (SELECT value FROM json_each(?))",
          asked,
        ) as Row[]
      ).map((r) => [r.id, r]),
    );
    let last = Number(this.#sql("SELECT coalesce(max(line), -1) AS last FROM objects")[0]?.last);
    for (const { id, after } of changes) {
      const was = were.get(id);
      const line = was?.line ?? places.get(id) ?? ++last;
      lines.set(id, line);
      const filed = was?.filed ?? null;
      if (after) rows.push({ id, line, text: JSON.stringify(after), filed });
      else if (filed !== null) rows.push({ id, line, text: null, filed });
      else gone.push(id);
    }
    for (const batch of batches(gone))
      this.#sql("DELETE FROM objects WHERE id IN (SELECT value FROM json_each(?))", batch);
    this.#write(rows, this.rev + 1);
    return lines;
  }

  #remember(who: string, changes: readonly Change[], lines: ReadonlyMap<string, number>): void {
    // what was taken back before can't be made again after another change
    const forget = (which: string, ...values: unknown[]) => {
      this.#sql(
        `DELETE FROM changes WHERE step IN (SELECT n FROM steps WHERE ${which})`,
        ...values,
      );
      this.#sql(`DELETE FROM steps WHERE ${which}`, ...values);
    };
    forget("who = ? AND undone = 1", who);
    const [{ n } = { n: 1 }] = this.#sql("SELECT coalesce(max(n), 0) + 1 AS n FROM steps");
    this.#sql("INSERT INTO steps VALUES (?, ?, 0)", n, who);
    const rows = changes.map(({ id, before, after }) => [
      id,
      lines.get(id),
      before ? JSON.stringify(before) : null,
      after ? JSON.stringify(after) : null,
    ]);
    for (const batch of batches(rows))
      this.#sql(
        `INSERT INTO changes SELECT ?, value->>0, value->>1, value->>2, value->>3 FROM json_each(?)`,
        n,
        batch,
      );
    forget(
      "who = ? AND n <= (SELECT n FROM steps WHERE who = ? ORDER BY n DESC LIMIT 1 OFFSET ?)",
      who,
      who,
      MAX_UNDO,
    );
  }

  /** The scene changed: deals it anew, and forgets the tiles that showed what differs. */
  #now(changed: number, scene = this.#scene): Answer {
    const before = this.#dealt;
    this.#scene = scene;
    this.#dealt = deal(scene);
    this.ctx.state.put("rev", this.rev + 1);
    const tiles: Tile[] = [];
    for (const box of differing(before, this.#dealt))
      for (const [z, kept] of this.#kept) {
        const { left, right, top, bottom } = tilesOver(box, z);
        const drop = (x: number, y: number) => {
          if (kept.delete(`${x}/${y}`)) tiles.push({ z, x, y });
        };
        if ((right - left + 1) * (bottom - top + 1) <= kept.size) {
          for (let x = left; x <= right; x++) for (let y = top; y <= bottom; y++) drop(x, y);
        } else
          for (const name of [...kept]) {
            const [x, y] = name.split("/").map(Number) as [number, number];
            if (x >= left && x <= right && y >= top && y <= bottom) drop(x, y);
          }
      }
    for (const batch of batches(tiles.map(({ z, x, y }) => [z, x, y])))
      this.#sql(
        `DELETE FROM tiles WHERE (z, x, y) IN
         (SELECT value->>0, value->>1, value->>2 FROM json_each(?))`,
        batch,
      );
    const names = tiles.map(nameOfTile);
    this.#recent = [...this.#recent, { rev: this.rev, tiles: names }].slice(-RECENT);
    return this.#answer(changed, names);
  }
  #answer(changed: number, tiles: string[]): Answer {
    return { changed, rev: this.rev, slots: this.slots, tiles };
  }

  // ---- what is asked ---------------------------------------------------------------------------

  /** A tile, kept until something in it changes. */
  async tile(tile: Tile): Promise<Uint8Array> {
    const { z, x, y } = tile;
    const [had] = this.#sql("SELECT data FROM tiles WHERE z = ? AND x = ? AND y = ?", z, x, y);
    if (had)
      return packed(new Uint8Array(had.data as ArrayBuffer), new DecompressionStream("gzip"));
    for (;;) {
      const { rev } = this;
      const bytes = cut(this.#scene, this.#dealt, tile);
      const data = await packed(bytes, new CompressionStream("gzip"));
      // a change came meanwhile: nobody would be told that this tile is out of date
      if (rev !== this.rev) continue;
      this.#sql("INSERT OR REPLACE INTO tiles VALUES (?, ?, ?, ?)", z, x, y, data);
      this.#keep(tile);
      return bytes;
    }
  }

  svg = () => svgOf(this.#scene);
  /** What makes something that a page drew by itself (src/hand.ts). */
  made = (what: Made): Step | undefined => madeBy(this.#scene, what);

  press = (on: Press) => press(this.#scene, this.#dealt, on);
  reach = (grab: Grab, keys: Keys) => reachOf(this.#scene, this.#dealt, grab, keys);
  /** The steps of a hand that lets go. */
  dropped = (drop: Drop) => dropped(this.#scene, this.#dealt, drop);
  look = (ids: readonly string[], rev?: number): Look => ({
    rev: this.rev,
    selected: selectedOf(this.#scene, ids),
    ...(rev !== this.rev && { list: partsIn(this.#scene) }),
  });
  within = (box: Box, inGroup?: string) => within(this.#scene, this.#dealt, box, inGroup);
  rubbed = (way: readonly Point[], by: number) => rubbed(this.#scene, this.#dealt, way, by);
  /** Goes into the group `id` at a place: what is taken there then. */
  enter(id: string, at: { x: number; y: number }, zoom: number): string | undefined {
    const hit = pick(this.#scene, this.#dealt, at, 4 / zoom);
    if (!hit) return undefined;
    for (const n of this.#scene.chain(this.#scene.get(hit.parent)))
      if (n.id === id) return taken(this.#scene, hit, id).id;
    return undefined;
  }

  list({ ids, box, from = 0, rows = ROWS }: Query) {
    const scene = this.#scene;
    const named = ids && new Set(ids);
    const seen = box && new Set(this.#dealt.find(box).map((p) => p.id));
    const all = [...scene.under(null)].filter(
      (n) => (!named || named.has(n.id)) && (!seen || seen.has(n.id)),
    );
    const its = this.box;
    return {
      total: all.length,
      ...(its && { box: its }),
      objects: all.slice(from, from + rows).map((object) => {
        const own = boundsOf(object, scene);
        const long = !named && JSON.stringify(object.props).length > LONG;
        return {
          object: long ? { ...object, props: {} } : object,
          ...(own && { box: own }),
          ...(long && { cut: true }),
        };
      }),
    };
  }
}

/** A step that can't be made, and which. */
export class WrongStep extends Error {
  constructor(
    readonly step: number,
    readonly why: Wrong,
  ) {
    super(why.message);
  }
}
