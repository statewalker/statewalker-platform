// The server part: each layer in an instance of its own (src/layer.ts), and the main one, which knows
// the instance of each file and answers the page's requests for tiles. Who may change a file is
// decided in the runtime half (src/layers.ts); tiles are asked for here, so their reader is checked
// here.

import {
  changed,
  defineServer,
  type ForwardedRequest,
  type ForwardedResponse,
  failed,
  instancesOf,
  type ServerContext,
  type ServerOf,
} from "@statewalker/core.sdk";
import { sameAgentAs } from "@statewalker/core.sdk/access";
import { s } from "@statewalker/core.sdk/schema";
import { type Answer, isTile, type Meta, type Tile, Unread } from "@statewalker/geo.shape-tiles";
import type { FileMove } from "@statewalker/system.files/api";
import { type Changes, DEEPEST, isLayer, LayerChanged, type Query, TILES } from "./api.js";
import { Layer, Refused } from "./layer.js";
import type { Unsaved } from "./layers.js";

const state = {
  /** In the main instance: the key of each layer's own instance by its file, and back. */
  keys: s.map(s.string()),
  files: s.map(s.string()),
  /** In a layer's: how its file was when it was read or written last. */
  stamp: s.nullable(s.string(), { default: null }),
  rev: s.integer({ default: 0 }),
  /** What is known of its shapes (@statewalker/geo.shape-tiles). */
  shapes: s.optional(s.json<Meta>({ type: "object" })),
};
type Ctx = ServerContext<typeof state>;

/** Each instance's layer, while it is awake. */
const layers = new WeakMap<object, Layer>();
function layerOf(ctx: Ctx): Layer {
  const layer = layers.get(ctx.state) ?? new Layer(ctx);
  layers.set(ctx.state, layer);
  return layer;
}
/** So long at once it makes tiles for which nobody waits, in ms. */
const SPELL = 500;

/** Whose changes are taken back together: a person's, and apart from them those of an agent of theirs. */
const whoOf = ({ envelope: { principal = "", agent } }: Ctx) =>
  agent === undefined ? principal : `${principal}|${sameAgentAs(agent)}`;

const tell = (ctx: Ctx, file: string, { rev, tiles }: Pick<Answer, "rev" | "tiles">) =>
  ctx.emit(changed(LayerChanged, { file, rev, tiles }));

/** What `work` answers, or why it can't. */
function asked<T>(work: () => T) {
  try {
    return work();
  } catch (e) {
    if (e instanceof Refused) return failed(e.code, e.data);
    throw e;
  }
}
/** A piece of a file taken over; the place where it can't be read. */
function piece(work: () => { again?: true }): { again?: true } | { line: number; reason: string } {
  try {
    return work();
  } catch (e) {
    if (e instanceof Unread) return { line: e.line, reason: e.message };
    throw e;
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
  /** Files were renamed or moved: their layers go with them. Answers those that are layers no more,
   * which are to be `dropped` once all of theirs is in the file. */
  async moved(ctx, moves: FileMove[]): Promise<{ file: string; key: string }[]> {
    const left: { file: string; key: string }[] = [];
    const [keys, files] = [ctx.state.map("keys"), ctx.state.map("files")];
    for (const { from, to } of moves)
      for (const [file, key] of keys.list(from)) {
        if (file !== from && !file.startsWith(`${from}/`)) continue;
        const now = to + file.slice(from.length);
        const there = keys.get(now);
        if (there) {
          files.delete(there);
          await ctx.instances.delete(there);
        }
        keys.delete(file);
        if (!isLayer(now)) {
          files.delete(key);
          left.push({ file: now, key });
          continue;
        }
        keys.put(now, key);
        files.put(key, now);
      }
    return left;
  },
  dropped: (ctx, key: string): Promise<void> => ctx.instances.delete(key),
  fileOf: ({ state }, key: string): string | undefined => state.map("files").get(key),
  /** `tiles/<key>/<z>/<x>/<y>[/<property>]`. What may not be read is not told from what is not there. */
  async fetch(ctx, { method, path }: ForwardedRequest): Promise<ForwardedResponse> {
    const [what, key = "", ...rest] = path.split("/");
    if (ctx.key !== undefined || what !== TILES || rest.length < 3 || rest.length > 4)
      return { status: 404 };
    if (method !== "GET") return { status: 405 };
    const file = ctx.state.map("files").get(key);
    if (!file) return { status: 404 };
    if (((await ctx.access.check([file]))[file] ?? "hidden") === "hidden") return { status: 404 };
    const [z, x, y] = rest.map((n) => (/^\d{1,7}$/.test(n) ? Number(n) : Number.NaN));
    const tile = { z, x, y } as Tile;
    if (!isTile(tile, DEEPEST)) return { status: 404 };
    let by = "";
    try {
      by = decodeURIComponent(rest[3] ?? "");
    } catch {
      return { status: 404 };
    }
    return {
      headers: {
        "content-type": "application/vnd.mapbox-vector-tile",
        "cache-control": "no-store",
      },
      body: await instancesOf<typeof server>(ctx).get(key).tile(tile, by),
    };
  },

  // ---- a layer's --------------------------------------------------------------------------------
  /** Undefined when the file is another than the one it knows: it is to be given. */
  at(ctx, stamp: string) {
    if (ctx.state.get("stamp") !== stamp) return undefined;
    const layer = layerOf(ctx);
    const { rev, recent, problem, kinds, where } = layer;
    return {
      ...{ rev, recent: [...recent], ...kinds },
      ...(where && { box: where }),
      ...(problem && { problem }),
    };
  },
  begin: (ctx): void => layerOf(ctx).begin(),
  /** The bytes from `at` on. `again`: all of it is to be given from its start. */
  more(ctx, file: string, bytes: Uint8Array, at: number) {
    const answer = piece(() => layerOf(ctx).more(bytes, at));
    // whoever waits sees how far it is
    if (at) tell(ctx, file, { rev: layerOf(ctx).rev, tiles: [] });
    return answer;
  },
  end: (ctx, stamp: string) => piece(() => layerOf(ctx).end(stamp)),
  wrong: (ctx, stamp: string, problem: { line: number; reason: string }): void =>
    layerOf(ctx).wrong(stamp, problem),
  page: (ctx, from?: number) => layerOf(ctx).page(from),
  /** What was changed until the change that `page` told of is in the file. */
  filed: (ctx, edits: number, stamp: string): void => layerOf(ctx).filed(edits, stamp),
  /** How the file was when it was read or written last. */
  stamp: ({ state }): string | null => state.get("stamp"),
  toWrite: (ctx): number => layerOf(ctx).toWrite,
  async alarm(ctx): Promise<void> {
    if (ctx.key === undefined) return;
    const { made, write } = await layerOf(ctx).woken(Date.now() + SPELL);
    const file = await instancesOf<typeof server>(ctx).main.fileOf(ctx.key);
    if (file === undefined) return;
    if (made) tell(ctx, file, made);
    if (write) ctx.emit({ unsaved: file } satisfies Unsaved);
  },

  describe: (ctx, property?: string) => layerOf(ctx).describe(property),
  find: (ctx, query: Query) => asked(() => layerOf(ctx).find(query)),
  edit: (ctx, file: string, changes: Changes) =>
    asked(() => {
      const { ids, answer } = layerOf(ctx).edit(whoOf(ctx), changes);
      if (answer.changed) tell(ctx, file, answer);
      return { changed: answer.changed, ids };
    }),
  undo(ctx, file: string, again = false) {
    const { ids, answer } = layerOf(ctx).undo(whoOf(ctx), again);
    if (answer.changed) tell(ctx, file, answer);
    return { changed: answer.changed, ids };
  },
  tile: (ctx, tile: Tile, by: string): Promise<Uint8Array> => layerOf(ctx).tile(tile, by),
} satisfies ServerOf<object, typeof state>;

export const server = defineServer(methods, { state });
