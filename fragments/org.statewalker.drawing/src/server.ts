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
  type ServerOf,
} from "@statewalker/core.sdk";
import type { FileMove } from "@statewalker/system.files/api";
import { DrawingChanged, type NotMade, type Query, type Step, TILES } from "./api.js";
import { read, Unread } from "./model/file.js";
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

/** Whose changes are taken back together: a person's, and apart from them those of an agent of theirs. */
const whoOf = ({ envelope: { principal = "", agent } }: Ctx) =>
  agent === undefined ? principal : `${principal}|${agent}`;

const tell = (ctx: Ctx, file: string, { rev, slots, tiles }: Answer) =>
  ctx.emit(changed(DrawingChanged, { file, rev, slots, tiles }));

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
  /** `tiles/<key>/<z>/<x>/<y>`. What may not be read is not told from what is not there. */
  async fetch(ctx, { method, path }: ForwardedRequest): Promise<ForwardedResponse> {
    const [what, key = "", ...rest] = path.split("/");
    if (ctx.key !== undefined || what !== TILES || rest.length !== 3) return { status: 404 };
    if (method !== "GET") return { status: 405 };
    const [z, x, y] = rest.map((n) => (/^\d{1,7}$/.test(n) ? Number(n) : Number.NaN));
    const tile = { z, x, y } as Tile;
    const file = ctx.state.map("files").get(key);
    if (!file || !isTile(tile)) return { status: 404 };
    if (((await ctx.access.check([file]))[file] ?? "hidden") === "hidden") return { status: 404 };
    return {
      headers: {
        "content-type": "application/vnd.mapbox-vector-tile",
        "cache-control": "no-store",
      },
      body: await instancesOf<typeof server>(ctx).get(key).tile(tile),
    };
  },

  // ---- a drawing's ------------------------------------------------------------------------------
  /** Undefined when the file is another than the one it knows: it is to be given (`take`). */
  at(ctx, stamp: string) {
    if (ctx.state.get("stamp") !== stamp) return undefined;
    const { slots, box, rev } = storeOf(ctx);
    return { slots, rev, ...(box && { box }) };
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
  edit(ctx, file: string, steps: readonly Step[]): { changed: number; ids: string[][] } | NotMade {
    try {
      const { ids, answer } = storeOf(ctx).edit(whoOf(ctx), steps);
      if (answer.changed) tell(ctx, file, answer);
      return { changed: answer.changed, ids };
    } catch (e) {
      if (!(e instanceof WrongStep)) throw e;
      return failed(e.why.code, { step: e.step, ...e.why.data }) as NotMade &
        Failed<string, unknown>;
    }
  },
  undo(ctx, file: string, again = false) {
    const { ids, answer } = storeOf(ctx).undo(whoOf(ctx), again);
    if (answer.changed) tell(ctx, file, answer);
    return { changed: answer.changed, ids };
  },
  tile: (ctx, tile: Tile): Promise<Uint8Array> => storeOf(ctx).tile(tile),
} satisfies ServerOf<object, typeof state>;

export const server = defineServer(methods, { state });
