// A drawing in its instance of the server part: its objects by their lines, what each person can take
// back, and the tiles that were asked for. The file is what counts: what somebody else wrote into it
// is taken over, object by object.

import type { ServerContext } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import {
  batches,
  Kept,
  type Meta,
  type Sql,
  type Tile,
  type Wronged,
} from "@statewalker/geo.shape-tiles";
import { generateNKeysBetween } from "fractional-indexing";
import {
  type Completed,
  type FormatObject,
  type FormatRead,
  MAX_UNDO,
  type Query,
  ROWS,
  type Step,
} from "./api.js";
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
import { FRAME, type Frame, lineOf, nodeOf, type Read, written } from "./model/file.js";
import type { Grab, Keys } from "./model/gestures.js";
import { boundsOf, KINDS } from "./model/kinds.js";
import { type Box, joined, type Point } from "./model/matrix.js";
import { pick, taken, within } from "./model/pick.js";
import { type Change, type Node, Scene } from "./model/scene.js";
import { type Dealt, deal, differing } from "./model/slots.js";
import { svgOf } from "./model/svg.js";
import { cut } from "./model/tiles.js";

/** Its stored values, beside its tables. */
export const state = {
  /** In the main instance: the key of each drawing's own instance by its file, and back. */
  keys: s.map(s.string()),
  files: s.map(s.string()),
  /** In a drawing's: how its file was when it was read or written last. */
  stamp: s.nullable(s.string(), { default: null }),
  frame: s.json<Frame>({ type: "object" }, { default: FRAME }),
  /** Of a file of another fragment's format: what that one knows of it, and its page. */
  known: s.string({ default: "" }),
  /** The text that this is of (`digestOf`, formats.ts). */
  digest: s.string({ default: "" }),
  page: s.nullable(s.json<Box>({ type: "object" }), { default: null }),
  rev: s.integer({ default: 0 }),
  /** It is a file of very many shapes, and what is known of them (@statewalker/geo.shape-tiles). */
  many: s.boolean({ default: false }),
  shapes: s.optional(s.json<Meta>({ type: "object" })),
};
export type Ctx = ServerContext<typeof state>;

/** An object whose props are longer is listed without them. */
const LONG = 4000;

export interface Answer {
  changed: number;
  rev: number;
  /** One when it is not said. */
  slots?: number;
  tiles: string[];
  /** Objects of other fragments' kinds that changed or are gone: those fragments are to be asked
   * what became of them (`complete`). */
  others?: Touched[];
}
export interface Touched {
  id: string;
  kind: string;
}
const touched = ({ id, kind }: Node): Touched => ({ id, kind });
const isOther = (node: Node | undefined): node is Node =>
  !!node && !Object.hasOwn(KINDS, node.kind);
const othersIn = (changes: readonly Change[]): Touched[] =>
  changes.flatMap(({ id, before, after }) => {
    const other = [after, before].find(isOther);
    return other ? [{ id, kind: other.kind }] : [];
  });

interface Row extends Record<string, unknown> {
  id: string;
  /** Its place among the lines of the file. */
  line: number;
  /** Its line; null for one that was removed and that the file still has. */
  text: string | null;
  /** Its line in the file as it was read or written last; null for one that is not there yet. */
  filed: string | null;
}

export class Store {
  #scene: Scene;
  #dealt: Dealt;
  readonly #kept: Kept;
  readonly #sql: Sql;
  #kinds: ReadonlySet<string> = new Set();
  /** Those of other fragments that the file brought, until they are worked out. */
  unasked: Touched[] = [];

  constructor(readonly ctx: Pick<Ctx, "storage" | "state">) {
    this.#sql = (query, ...values) => ctx.storage.sql.exec(query, ...values).toArray();
    for (const table of [
      "objects (id TEXT PRIMARY KEY, line INTEGER, text TEXT, filed TEXT, rev INTEGER)",
      "steps (n INTEGER PRIMARY KEY, who TEXT, undone INTEGER)",
      "changes (step INTEGER, id TEXT, line INTEGER, before TEXT, after TEXT, PRIMARY KEY (step, id))",
    ])
      this.#sql(`CREATE TABLE IF NOT EXISTS ${table}`);
    this.#scene = this.#load();
    this.unasked = [...this.#scene.nodes.values()].filter(isOther).map(touched);
    this.#dealt = deal(this.#scene);
    this.#kept = new Kept(this.#sql);
  }

  #load(): Scene {
    const rows = this.#sql("SELECT text FROM objects WHERE text IS NOT NULL");
    return new Scene(rows.map(({ text }) => nodeOf(text as string)));
  }
  /** The kinds that other fragments add here. */
  set kinds(kinds: readonly string[]) {
    this.#kinds = new Set(kinds);
    this.#scene.others = this.#kinds;
  }
  /** All objects of those kinds. */
  get others(): Node[] {
    return this.#kinds.size
      ? [...this.#scene.nodes.values()].filter((n) => this.#kinds.has(n.kind))
      : [];
  }
  /** What `work` changes, and how all is drawn then: when that can't be worked out, nothing is
   * changed, and nothing of it is stored. */
  #changed(work: () => void): { changes: Change[]; dealt: Dealt } {
    let dealt = this.#dealt;
    const changes = this.#scene.change(() => {
      work();
      dealt = deal(this.#scene);
    });
    return { changes, dealt };
  }
  /** What other fragments say that their objects are now. Of `who`'s last change it is a part. */
  complete(done: readonly Completed[], who?: string): Answer {
    this.unasked = [];
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    const { changes, dealt } = this.#changed(() => {
      for (const { id, ...now } of done) {
        const node = this.#scene.get(id);
        if (!isOther(node)) continue;
        const next = { ...node, ...now };
        if (!same(next, node)) this.#scene.put(next);
      }
    });
    if (!changes.length) return this.#answer(0, []);
    const lines = this.#record(changes);
    const [step] =
      who === undefined
        ? []
        : this.#sql(
            "SELECT n FROM steps WHERE who = ? AND undone = 0 ORDER BY n DESC LIMIT 1",
            who,
          );
    if (step) this.#add(step.n as number, changes, lines);
    return this.#now(changes.length, dealt);
  }
  get rev(): number {
    return this.ctx.state.get("rev");
  }
  get slots(): number {
    return this.#dealt.count;
  }
  get recent(): readonly Wronged[] {
    return this.#kept.recent;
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
    // one that can't be drawn is not taken over: it would be found here again and again
    const next = new Scene(scene.values());
    next.others = this.#kinds;
    const dealt = changed ? deal(next) : this.#dealt;
    const { state } = this.ctx;
    for (const batch of batches(gone))
      this.#sql("DELETE FROM objects WHERE id IN (SELECT value FROM json_each(?))", batch);
    this.#write(rows, this.rev + 1);
    state.put("frame", frame);
    state.put("stamp", stamp);
    if (!changed) return this.#answer(0, []);
    this.unasked = [...scene.values()].filter(isOther).map(touched);
    return this.#now(changed, dealt, next);
  }

  /** The same of a file of another format. An object that was here keeps its place, where its
   * neighbors leave it that. */
  bring({ objects, known, page }: FormatRead, stamp: string, digest: string): Answer {
    const lines = new Map<string, string>();
    const inside = new Map<string | null, FormatObject[]>();
    for (const object of objects) {
      const its = inside.get(object.parent) ?? [];
      inside.set(object.parent, its);
      its.push(object);
    }
    const orders = new Map<string, string>();
    for (const [parent, its] of inside)
      for (const [id, order] of this.#ordered(parent, its)) orders.set(id, order);
    for (const object of objects)
      lines.set(object.id, lineOf({ ...object, order: orders.get(object.id) } as Node));
    const { state } = this.ctx;
    state.put("known", known);
    state.put("digest", digest);
    state.put("page", page ?? null);
    return this.take({ frame: FRAME, lines }, stamp);
  }
  #ordered(parent: string | null, its: readonly FormatObject[]): [id: string, order: string][] {
    const own = its.map(({ id }) => {
      const was = this.#scene.get(id);
      return was?.parent === parent ? was.order : undefined;
    });
    let last: string | null = null;
    const out: [string, string][] = [];
    for (let i = 0; i < its.length; ) {
      const order = own[i];
      if (order && (last === null || order > last)) {
        out.push([(its[i] as FormatObject).id, order]);
        last = order;
        i++;
        continue;
      }
      let end = i + 1;
      while (end < its.length && !((own[end] ?? "") > (last ?? ""))) end++;
      const keys = generateNKeysBetween(last, own[end] ?? null, end - i);
      for (const [k, key] of keys.entries()) out.push([(its[i + k] as FormatObject).id, key]);
      last = keys.at(-1) ?? last;
      i = end;
    }
    return out;
  }
  /** What is to be written into a file of another format: each after what it is in, and after what it
   * is above. */
  objects(): { objects: FormatObject[]; known: string; rev: number } {
    const objects = Array.from(this.#scene.under(null), ({ order: _, ...object }) => object);
    return {
      objects: objects as FormatObject[],
      known: this.ctx.state.get("known"),
      rev: this.rev,
    };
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

  /** The same of a file of another format, and how it says each object, which may be another way
   * than ours: when it is read again, who changed what is told by it. */
  patched(rev: number, stamp: string, its: FormatRead, digest: string): void {
    this.filed(rev, stamp);
    this.ctx.state.put("known", its.known);
    this.ctx.state.put("digest", digest);
    const lines = its.objects.flatMap((object) => {
      const order = this.#scene.get(object.id)?.order;
      return order === undefined ? [] : [[object.id, lineOf({ ...object, order } as Node)]];
    });
    for (const batch of batches(lines))
      this.#sql(
        `UPDATE objects SET filed = its.line FROM
         (SELECT value->>0 AS id, value->>1 AS line FROM json_each(?)) AS its
         WHERE objects.id = its.id AND objects.filed IS NOT its.line`,
        batch,
      );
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
    const { changes, dealt } = this.#changed(() => {
      for (const [i, step] of steps.entries())
        try {
          ids.push(runStep(this.#scene, step));
        } catch (e) {
          throw e instanceof Wrong ? new WrongStep(i + 1, e) : e;
        }
    });
    const lines = this.#record(changes);
    if (changes.length) this.#remember(who, changes, lines);
    if (!changes.length) return { ids, answer: this.#answer(0, []) };
    return { ids, answer: { ...this.#now(changes.length, dealt), others: othersIn(changes) } };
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
      const { changes, dealt } = this.#changed(() =>
        takeBack(this.#scene, again ? reversed(all) : all),
      );
      this.#sql("UPDATE steps SET undone = ? WHERE n = ?", again ? 0 : 1, step.n);
      // others changed all of it since: the one before it is next
      if (!changes.length) continue;
      this.#record(changes, new Map(rows.map((r) => [r.id as string, r.line as number])));
      const ids = changes.filter((c) => c.after).map((c) => c.id);
      return { ids, answer: { ...this.#now(changes.length, dealt), others: othersIn(changes) } };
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
      if (after) rows.push({ id, line, text: lineOf(after), filed });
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
    this.#add(n as number, changes, lines);
    forget(
      "who = ? AND n <= (SELECT n FROM steps WHERE who = ? ORDER BY n DESC LIMIT 1 OFFSET ?)",
      who,
      who,
      MAX_UNDO,
    );
  }

  /** Step `n` is about `changes` too: what it found before it stays. */
  #add(n: number, changes: readonly Change[], lines: ReadonlyMap<string, number>): void {
    const rows = changes.map(({ id, before, after }) => [
      id,
      lines.get(id),
      before ? JSON.stringify(before) : null,
      after ? JSON.stringify(after) : null,
    ]);
    for (const batch of batches(rows))
      this.#sql(
        `INSERT INTO changes SELECT ?, value->>0, value->>1, value->>2, value->>3 FROM json_each(?)
         WHERE true ON CONFLICT (step, id) DO UPDATE SET after = excluded.after`,
        n,
        batch,
      );
  }

  /** The scene changed, and is drawn as `dealt` says: forgets the tiles that showed what differs. */
  #now(changed: number, dealt: Dealt, scene = this.#scene): Answer {
    const before = this.#dealt;
    this.#scene = scene;
    this.#dealt = dealt;
    this.ctx.state.put("rev", this.rev + 1);
    const names = this.#kept.drop(differing(before, this.#dealt));
    this.#kept.tell(this.rev, names);
    return this.#answer(changed, names);
  }
  #answer(changed: number, tiles: string[]): Answer {
    return { changed, rev: this.rev, slots: this.slots, tiles };
  }

  // ---- what is asked ---------------------------------------------------------------------------

  /** A tile, kept until something in it changes. */
  async tile(tile: Tile): Promise<Uint8Array> {
    const had = await this.#kept.get(tile);
    if (had) return had;
    for (;;) {
      const { rev } = this;
      const bytes = cut(this.#scene, this.#dealt, tile);
      if (await this.#kept.put(tile, bytes, () => rev === this.rev)) return bytes;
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
