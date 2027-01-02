// The server part: each drawing in an instance of its own (src/store.ts), and the main one, which
// knows the instance of each file and answers the page's requests for tiles. Who may change a file is
// decided in the runtime half (src/drawings.ts); tiles are asked for here, so their reader is checked
// here.

import {
  changed,
  defineServer,
  type Failed,
  type ForwardedRequest,
  type ForwardedResponse,
  failed,
  instancesOf,
  isFailed,
  type ServerOf,
} from "@statewalker/core.sdk";
import { sameAgentAs } from "@statewalker/core.sdk/access";
import { isTile, Unread as NoGeoJson, type Tile } from "@statewalker/geo.shape-tiles";
import type { FileMove } from "@statewalker/system.files/api";
import {
  type Completed,
  DrawingChanged,
  type FormatRead,
  type NotMade,
  PICTURES,
  type Query,
  type Step,
  TILES,
} from "./api.js";
import type { Unsaved } from "./drawings.js";
import type { Drop, Lifted, Made, Press, Taken } from "./hand.js";
import { read, Unread } from "./model/file.js";
import type { Grab, Keys } from "./model/gestures.js";
import type { Box, Point } from "./model/matrix.js";
import { Shapes } from "./shapes/store.js";
import { type Answer, type Ctx, Store, state, type Touched, WrongStep } from "./store.js";

/** Each instance's drawing, while it is awake. */
const stores = new WeakMap<object, Store | Shapes>();
function storeOf(ctx: Ctx): Store | Shapes {
  let store = stores.get(ctx.state);
  if (!store) {
    store = ctx.state.get("many") ? new Shapes(ctx) : new Store(ctx);
    stores.set(ctx.state, store);
  }
  return store;
}
/** The one of a drawing, all of it in memory. */
function drawingOf(ctx: Ctx): Store {
  const store = storeOf(ctx);
  if (store instanceof Shapes) throw new Error("It holds shapes in tables");
  return store;
}
/** The one of very many shapes, in tables. */
function shapesOf(ctx: Ctx): Shapes {
  if (!ctx.state.get("many")) {
    ctx.state.put("many", true);
    stores.delete(ctx.state);
  }
  return storeOf(ctx) as Shapes;
}

/** So long at once it makes tiles for which nobody waits, in ms. */
const SPELL = 500;

/** Objects handed to a page to be moved, when they are too long for its surface: among the
 * fragment's routes, `lifted/<key>/<name>`, for as long as the instance is awake. */
const LIFTED = "lifted";
/** The longest that goes in the surface: one may have 256 KiB in all. */
const IN_SURFACE = 150_000;
const KEPT = 8;
const handed = new WeakMap<object, Map<string, string>>();
function byAddress(ctx: Ctx, nodes: unknown): { address: string } | undefined {
  const text = JSON.stringify(nodes);
  if (text.length <= IN_SURFACE || ctx.key === undefined) return undefined;
  const all = handed.get(ctx.state) ?? new Map<string, string>();
  handed.set(ctx.state, all);
  const name = crypto.randomUUID();
  all.set(name, text);
  for (const old of [...all.keys()].slice(0, -KEPT)) all.delete(old);
  return { address: `${LIFTED}/${ctx.key}/${name}` };
}

/** Whose changes are taken back together: a person's, and apart from them those of an agent of theirs. */
const whoOf = ({ envelope: { principal = "", agent } }: Ctx) =>
  agent === undefined ? principal : `${principal}|${sameAgentAs(agent)}`;

const tell = (ctx: Ctx, file: string, { rev, slots = 1, tiles }: Answer) =>
  ctx.emit(changed(DrawingChanged, { file, rev, slots, tiles }));
/** The tiles of a change that is told of once other fragments said what became of their objects. */
const untold = new WeakMap<object, string[]>();
const told = (ctx: Ctx, file: string, answer: Answer): { others?: Touched[] } => {
  const { others } = answer;
  if (!others?.length) {
    tell(ctx, file, answer);
    return {};
  }
  untold.set(ctx.state, answer.tiles);
  return { others };
};

function edited(
  ctx: Ctx,
  file: string,
  steps: readonly Step[],
): { changed: number; ids: string[][]; others?: Touched[] } | NotMade {
  return asked(() => {
    const { ids, answer } = storeOf(ctx).edit(whoOf(ctx), steps);
    return {
      changed: answer.changed,
      ids,
      ...(answer.changed && told(ctx, file, answer)),
    };
  });
}
/** What `work` answers, or why it can't. */
function asked<T>(work: () => T): T | NotMade {
  try {
    return work();
  } catch (e) {
    if (!(e instanceof WrongStep)) throw e;
    return failed(e.why.code, { step: e.step, ...e.why.data }) as NotMade & Failed<string, unknown>;
  }
}
/** A piece of a file taken over; the place where it can't be read. */
function piece(work: () => { again?: true }): { again?: true } | { line: number; reason: string } {
  try {
    return work();
  } catch (e) {
    if (e instanceof NoGeoJson) return { line: e.line, reason: e.message };
    throw e;
  }
}

/** What tells how a file is read. */
const ending = (file: string) => /\.[^./]*$/.exec(file)?.[0].toLowerCase();

const methods = {
  // ---- the main instance's ----------------------------------------------------------------------
  keyOf({ state }, file: string): string {
    let key = state.map("keys").get(file);
    if (!key) {
      key = crypto.randomUUID().replaceAll("-", "");
      state.map("keys").put(file, key);
      state.map("files").put(key, file);
    }
    return key;
  },
  /** Files were renamed or moved: their drawings go with them. Answers those whose file is of another
   * kind now, which are to be `dropped` once all of theirs is in it. */
  async moved(ctx, moves: FileMove[]): Promise<{ from: string; file: string; key: string }[]> {
    const left: { from: string; file: string; key: string }[] = [];
    const [keys, files] = [ctx.state.map("keys"), ctx.state.map("files")];
    for (const { from, to } of moves)
      for (const [file, key] of keys.list(from)) {
        if (file !== from && !file.startsWith(`${from}/`)) continue;
        const now = to + file.slice(from.length);
        const there = keys.get(now);
        if (there) files.delete(there);
        keys.delete(file);
        // what is held of it is of another kind
        if (ending(file) !== ending(now)) {
          files.delete(key);
          left.push({ from: file, file: now, key });
          continue;
        }
        keys.put(now, key);
        files.put(key, now);
      }
    return left;
  },
  dropped: (ctx, key: string): Promise<void> => ctx.instances.delete(key),
  /** How the file was when it was read or written last. */
  stamp: ({ state }): string | null => state.get("stamp"),
  fileOf: ({ state }, key: string): string | undefined => state.map("files").get(key),
  /** Nothing is known of the file any more: another is made in its place. */
  async forget(ctx, file: string): Promise<void> {
    const key = ctx.state.map("keys").get(file);
    if (!key) return;
    ctx.state.map("keys").delete(file);
    ctx.state.map("files").delete(key);
    await ctx.instances.delete(key);
  },
  /** `tiles/<key>/<z>/<x>/<y>`, `pictures/<key>` and `lifted/<key>/<name>`. What may not be read is not told from what is not there. */
  async fetch(ctx, { method, path }: ForwardedRequest): Promise<ForwardedResponse> {
    const [what, key = "", ...rest] = path.split("/");
    const parts: Record<string, number> = { [TILES]: 3, [LIFTED]: 1, [PICTURES]: 0 };
    if (ctx.key !== undefined || rest.length !== parts[what ?? ""]) return { status: 404 };
    if (method !== "GET") return { status: 405 };
    const file = ctx.state.map("files").get(key);
    if (!file) return { status: 404 };
    if (((await ctx.access.check([file]))[file] ?? "hidden") === "hidden") return { status: 404 };
    const drawing = instancesOf<typeof server>(ctx).get(key);
    if (what === PICTURES) {
      const svg = await drawing.svg();
      if (isFailed(svg)) return { status: 413 };
      return {
        headers: {
          "content-type": "image/svg+xml",
          "cache-control": "no-store",
          // it loads nothing and runs nothing, opened by itself too
          "content-security-policy": "default-src 'none'",
          "x-content-type-options": "nosniff",
        },
        body: new TextEncoder().encode(svg as string),
      };
    }
    if (what === LIFTED) {
      const text = await drawing.lifted(rest[0] as string);
      if (text === undefined) return { status: 404 };
      return {
        headers: { "content-type": "application/json", "cache-control": "no-store" },
        body: new TextEncoder().encode(text),
      };
    }
    const [z, x, y] = rest.map((n) => (/^\d{1,7}$/.test(n) ? Number(n) : Number.NaN));
    const tile = { z, x, y } as Tile;
    if (!isTile(tile)) return { status: 404 };
    return {
      headers: {
        "content-type": "application/vnd.mapbox-vector-tile",
        "cache-control": "no-store",
      },
      body: await drawing.tile(tile),
    };
  },

  // ---- a drawing's ------------------------------------------------------------------------------
  /** Undefined when the file is another than the one it knows: it is to be given (`take`). */
  at(ctx, stamp: string, kinds: readonly string[] = []) {
    if (ctx.state.get("stamp") !== stamp) return undefined;
    const store = storeOf(ctx);
    if (store instanceof Store) store.kinds = kinds;
    const unasked = (store instanceof Store && kinds.length && store.unasked) || [];
    const { slots, box, rev, recent } = store;
    const page = ctx.state.get("page");
    const { problem } = store instanceof Shapes ? store : {};
    return {
      ...{ slots, rev, recent: [...recent] },
      ...(box && { box }),
      ...(page && { page }),
      ...(problem && { problem }),
      ...(unasked.length && { unasked }),
    };
  },
  /** All objects of the kinds that other fragments add. */
  others: (ctx) => drawingOf(ctx).others,
  /** What those fragments say that their objects are now, and the change that this is. */
  complete(ctx, file: string, done: readonly Completed[], own: boolean): { rev: number } {
    const answer = drawingOf(ctx).complete(done, own ? whoOf(ctx) : undefined);
    const before = untold.get(ctx.state);
    untold.delete(ctx.state);
    if (before || answer.changed)
      tell(ctx, file, { ...answer, tiles: [...new Set([...(before ?? []), ...answer.tiles])] });
    return { rev: answer.rev };
  },
  take(ctx, file: string, text: string, stamp: string) {
    let its: ReturnType<typeof read>;
    try {
      its = read(text);
    } catch (e) {
      if (e instanceof Unread) return { line: e.line, reason: e.message };
      throw e;
    }
    const answer = drawingOf(ctx).take(its, stamp);
    if (answer.changed) tell(ctx, file, answer);
    return undefined;
  },
  /** What a file of another fragment's format says. */
  bring(ctx, file: string, its: FormatRead, stamp: string, digest: string): void {
    const answer = drawingOf(ctx).bring(its, stamp, digest);
    if (answer.changed) tell(ctx, file, answer);
  },
  objects: (ctx) => drawingOf(ctx).objects(),
  /** What its format knows of the text `digest`. */
  known: ({ state }, digest: string): string | undefined =>
    state.get("digest") === digest ? state.get("known") : undefined,
  /** What was changed until `rev` is in the file, which says `its` now. */
  patched: (ctx, rev: number, stamp: string, its: FormatRead, digest: string): void =>
    drawingOf(ctx).patched(rev, stamp, its, digest),
  text: (ctx) => drawingOf(ctx).text(),
  /** What was changed until `rev`, or until the change that `page` told of, is in the file. */
  filed: (ctx, rev: number, stamp: string): void => storeOf(ctx).filed(rev, stamp),
  list: (ctx, query: Query) => asked(() => storeOf(ctx).list(query)),

  // a file of very many shapes comes and goes in pieces
  begin: (ctx): void => shapesOf(ctx).begin(),
  /** The bytes from `at` on. `again`: all of it is to be given from its start. */
  more(ctx, file: string, bytes: Uint8Array, at: number) {
    const answer = piece(() => shapesOf(ctx).more(bytes, at));
    // whoever waits sees how far it is
    const { rev, slots } = storeOf(ctx);
    if (at) tell(ctx, file, { changed: 0, rev, slots, tiles: [] });
    return answer;
  },
  end(ctx, stamp: string) {
    return piece(() => shapesOf(ctx).end(stamp));
  },
  wrong(ctx, stamp: string, problem: { line: number; reason: string }): void {
    shapesOf(ctx).wrong(stamp, problem);
  },
  page: (ctx, from?: number) => shapesOf(ctx).page(from),
  toWrite: (ctx): number => shapesOf(ctx).toWrite,
  async alarm(ctx): Promise<void> {
    const store = storeOf(ctx);
    if (!(store instanceof Shapes) || ctx.key === undefined) return;
    const { made, write } = await store.woken(Date.now() + SPELL);
    const file = await instancesOf<typeof server>(ctx).main.fileOf(ctx.key);
    if (file === undefined) return;
    if (made) tell(ctx, file, made);
    if (write) ctx.emit({ unsaved: file } satisfies Unsaved);
  },
  edit: (ctx, file: string, steps: readonly Step[]) => edited(ctx, file, steps),
  undo(ctx, file: string, again = false) {
    const { ids, answer } = storeOf(ctx).undo(whoOf(ctx), again);
    return {
      changed: answer.changed,
      ids,
      ...(answer.changed && told(ctx, file, answer)),
    };
  },
  press(ctx, on: Press): Omit<Taken, "lifted"> & { lifted?: Lifted } {
    const { lifted, ...its } = storeOf(ctx).press(on);
    if (!lifted) return its;
    return { ...its, lifted: { ...lifted, nodes: byAddress(ctx, lifted.nodes) ?? lifted.nodes } };
  },
  lifted: (ctx, name: string) => handed.get(ctx.state)?.get(name),
  reach: (ctx, grab: Grab, keys: Keys) => storeOf(ctx).reach(grab, keys),
  svg: (ctx) => asked(() => storeOf(ctx).svg()),
  /** Makes what a page drew by itself; as `drop`. */
  make(ctx, file: string, what: Made) {
    const store = storeOf(ctx);
    const step = store.made(what);
    if (!step) return failed("bad-step", { step: 1, reason: "nothing can be made of it" });
    const made = edited(ctx, file, [step]);
    return isFailed(made) ? made : { ...made, rev: store.rev };
  },
  /** What the hand made is one change; `ids` are those it is about now. */
  drop(ctx, file: string, drop: Drop) {
    const store = storeOf(ctx);
    const steps = store.dropped(drop);
    const made = steps.length ? edited(ctx, file, steps) : { changed: 0, ids: [] as string[][] };
    return isFailed(made) ? made : { ...made, rev: store.rev };
  },
  look: (ctx, ids: readonly string[], rev?: number) => storeOf(ctx).look(ids, rev),
  within: (ctx, box: Box, inGroup?: string) => asked(() => storeOf(ctx).within(box, inGroup)),
  rubbed: (ctx, way: readonly Point[], by: number) => storeOf(ctx).rubbed(way, by),
  enter: (ctx, id: string, at: Point, zoom: number) => storeOf(ctx).enter(id, at, zoom),
  tile: (ctx, tile: Tile): Promise<Uint8Array> => storeOf(ctx).tile(tile),
} satisfies ServerOf<object, typeof state>;

export const server = defineServer(methods, { state });
