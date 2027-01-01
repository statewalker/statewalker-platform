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
import type { FileMove } from "@statewalker/system.files/api";
import { DrawingChanged, type NotMade, PICTURES, type Query, type Step, TILES } from "./api.js";
import type { Drop, Lifted, Made, Press, Taken } from "./hand.js";
import { read, Unread } from "./model/file.js";
import type { Grab, Keys } from "./model/gestures.js";
import type { Box, Point } from "./model/matrix.js";
import { isTile, type Tile } from "./model/tiles.js";
import { type Answer, type Ctx, Store, state, WrongStep } from "./store.js";

/** Each instance's drawing, while it is awake. */
const stores = new WeakMap<object, Store>();
function storeOf(ctx: Ctx): Store {
  let store = stores.get(ctx.state);
  if (!store) {
    store = new Store(ctx);
    stores.set(ctx.state, store);
  }
  return store;
}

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
  agent === undefined ? principal : `${principal}|${agent}`;

const tell = (ctx: Ctx, file: string, { rev, slots, tiles }: Answer) =>
  ctx.emit(changed(DrawingChanged, { file, rev, slots, tiles }));

function edited(
  ctx: Ctx,
  file: string,
  steps: readonly Step[],
): { changed: number; ids: string[][] } | NotMade {
  try {
    const { ids, answer } = storeOf(ctx).edit(whoOf(ctx), steps);
    if (answer.changed) tell(ctx, file, answer);
    return { changed: answer.changed, ids };
  } catch (e) {
    if (!(e instanceof WrongStep)) throw e;
    return failed(e.why.code, { step: e.step, ...e.why.data }) as NotMade & Failed<string, unknown>;
  }
}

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
  /** Files were renamed or moved: their drawings go with them. */
  moved(ctx, moves: FileMove[]): void {
    const [keys, files] = [ctx.state.map("keys"), ctx.state.map("files")];
    for (const { from, to } of moves)
      for (const [file, key] of keys.list(from)) {
        if (file !== from && !file.startsWith(`${from}/`)) continue;
        const now = to + file.slice(from.length);
        const there = keys.get(now);
        if (there) files.delete(there);
        keys.delete(file);
        keys.put(now, key);
        files.put(key, now);
      }
  },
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
    if (what === PICTURES)
      return {
        headers: {
          "content-type": "image/svg+xml",
          "cache-control": "no-store",
          // it loads nothing and runs nothing, opened by itself too
          "content-security-policy": "default-src 'none'",
          "x-content-type-options": "nosniff",
        },
        body: new TextEncoder().encode(await drawing.svg()),
      };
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
  at(ctx, stamp: string) {
    if (ctx.state.get("stamp") !== stamp) return undefined;
    const { slots, box, rev, recent } = storeOf(ctx);
    return { slots, rev, recent: [...recent], ...(box && { box }) };
  },
  take(ctx, file: string, text: string, stamp: string) {
    let its: ReturnType<typeof read>;
    try {
      its = read(text);
    } catch (e) {
      if (e instanceof Unread) return { line: e.line, reason: e.message };
      throw e;
    }
    const answer = storeOf(ctx).take(its, stamp);
    if (answer.changed) tell(ctx, file, answer);
    return undefined;
  },
  text: (ctx) => storeOf(ctx).text(),
  filed: (ctx, rev: number, stamp: string): void => storeOf(ctx).filed(rev, stamp),
  list: (ctx, query: Query) => storeOf(ctx).list(query),
  edit: (ctx, file: string, steps: readonly Step[]) => edited(ctx, file, steps),
  undo(ctx, file: string, again = false) {
    const { ids, answer } = storeOf(ctx).undo(whoOf(ctx), again);
    if (answer.changed) tell(ctx, file, answer);
    return { changed: answer.changed, ids };
  },
  press(ctx, on: Press): Omit<Taken, "lifted"> & { lifted?: Lifted } {
    const { lifted, ...its } = storeOf(ctx).press(on);
    if (!lifted) return its;
    return { ...its, lifted: { ...lifted, nodes: byAddress(ctx, lifted.nodes) ?? lifted.nodes } };
  },
  lifted: (ctx, name: string) => handed.get(ctx.state)?.get(name),
  reach: (ctx, grab: Grab, keys: Keys) => storeOf(ctx).reach(grab, keys),
  svg: (ctx) => storeOf(ctx).svg(),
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
  within: (ctx, box: Box, inGroup?: string) => storeOf(ctx).within(box, inGroup),
  rubbed: (ctx, way: readonly Point[], by: number) => storeOf(ctx).rubbed(way, by),
  enter: (ctx, id: string, at: Point, zoom: number) => storeOf(ctx).enter(id, at, zoom),
  tile: (ctx, tile: Tile): Promise<Uint8Array> => storeOf(ctx).tile(tile),
} satisfies ServerOf<object, typeof state>;

export const server = defineServer(methods, { state });
