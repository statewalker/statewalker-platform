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
import {
  type Changes,
  DEEPEST,
  isAsked,
  isShapes,
  isTiles,
  LayerChanged,
  type Query,
  TILES,
} from "./api.js";
import { type Given, question } from "./archives.js";
import { Changing, Layer, Refused } from "./layer.js";
import type { Unsaved } from "./layers.js";
import { TurnFlow, type TurnParams } from "./turn.js";

/** Answers of one file, each of other values, that are kept: all of a map with many of them. */
const KEPT = 40;
/** An answer asked for in this time is kept beside them, in ms, up to so many. */
const USED = 10 * 60_000;
const MOST = 200;
/** So exactly it is known when they were asked for, in ms. */
const MINUTE = 60_000;

const state = {
  /** In the main instance: the key of each layer's own instance by its file, and back. */
  keys: s.map(s.string()),
  files: s.map(s.string()),
  /** When a layer that is an answer was asked for last. */
  asked: s.map(s.integer()),
  /** In a layer's: how its file was when it was read or written last. */
  stamp: s.nullable(s.string(), { default: null }),
  rev: s.integer({ default: 0 }),
  /** In an answer's: the files that its shapes, and its tiles, may be of. */
  reads: s.optional(s.array(s.string())),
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

/** What `look` finds in the layer. Undefined when it holds something else by now than
 * the answer `stamp`, or another file came meanwhile. */
async function looked<T>(
  { state }: Ctx,
  stamp: string | undefined,
  look: () => Promise<T>,
): Promise<T | undefined> {
  const isOf = () => stamp === undefined || state.get("stamp") === stamp;
  if (!isOf()) return undefined;
  try {
    const found = await look();
    return isOf() ? found : undefined;
  } catch (e) {
    if (e instanceof Changing) return undefined;
    throw e;
  }
}

const methods = {
  // ---- the main instance's ----------------------------------------------------------------------
  async keyOf({ state, instances }, file: string, asks?: { values: string }): Promise<string> {
    const [keys, files, asked] = [state.map("keys"), state.map("files"), state.map("asked")];
    // no name of a file has a line's end before what makes an answer one of its own
    const name = asks ? `${file}\n${asks.values}` : file;
    let key = keys.get(name);
    if (!key) {
      key = crypto.randomUUID().replaceAll("-", "");
      keys.put(name, key);
      files.put(key, file);
      if (asks) {
        const late = Date.now() - USED;
        const others = [...keys.list(`${file}\n`)]
          .filter(([, other]) => other !== key)
          .map(([name, key]) => ({ name, key, at: asked.get(key) ?? 0 }))
          .sort((a, b) => b.at - a.at);
        for (const [i, old] of others.entries()) {
          if (i < KEPT - 1 || (old.at > late && i < MOST - 1)) continue;
          keys.delete(old.name);
          files.delete(old.key);
          asked.delete(old.key);
          await instances.delete(old.key);
        }
      }
    }
    if (asks && Date.now() - (asked.get(key) ?? 0) > MINUTE) asked.put(key, Date.now());
    return key;
  },
  async start({ jobs }: Ctx, title: string, params: TurnParams): Promise<string> {
    if (!jobs) throw new Error("This host runs no jobs");
    return jobs.start(TurnFlow, { title, params, resources: [params.file] });
  },
  /** An answer is there: its layer goes when it was forgotten meanwhile. */
  async answered({ state, instances }, key: string): Promise<void> {
    if (!state.map("files").get(key)) await instances.delete(key);
  },
  /** Files were renamed or moved: their layers go with them. Answers those that are layers no more,
   * which are to be `dropped` once all of theirs is in the file. */
  async moved(ctx, moves: FileMove[]): Promise<{ file: string; key: string }[]> {
    const left: { file: string; key: string }[] = [];
    const [keys, files, asked] = [
      ctx.state.map("keys"),
      ctx.state.map("files"),
      ctx.state.map("asked"),
    ];
    for (const { from, to } of moves)
      for (const [name, key] of keys.list(from)) {
        const [file = ""] = name.split("\n");
        if (file !== from && !file.startsWith(`${from}/`)) continue;
        // one that is another kind of file now is another layer
        const tiles = isTiles(file) && isTiles(to + file.slice(from.length));
        if (isAsked(file) || (isTiles(file) && !tiles)) {
          // it is asked anew where it is
          keys.delete(name);
          files.delete(key);
          asked.delete(key);
          await ctx.instances.delete(key);
          continue;
        }
        const now = to + file.slice(from.length);
        const there = keys.get(now);
        if (there) {
          files.delete(there);
          await ctx.instances.delete(there);
        }
        keys.delete(file);
        // one that is asked in SQL now is another layer
        if (!isShapes(now) && !isTiles(file)) {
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
    const sees = async (uris: string[]) => {
      const may = await ctx.access.check(uris);
      return uris.every((uri) => (may[uri] ?? "hidden") !== "hidden");
    };
    if (!(await sees([file]))) return { status: 404 };
    const [z, x, y] = rest.map((n) => (/^\d{1,7}$/.test(n) ? Number(n) : Number.NaN));
    const tile = { z, x, y } as Tile;
    if (isTiles(file)) {
      const given = (await ctx.ask(...question(ctx.appRuntime, file, tile))) as Given;
      // no tile there is no error, and a page would note one
      if (!given) return { status: 204 };
      return {
        headers: { "content-type": given.type, "cache-control": "no-store" },
        body: given.bytes,
      };
    }
    if (!isTile(tile, DEEPEST)) return { status: 404 };
    let by = "";
    try {
      by = decodeURIComponent(rest[3] ?? "");
    } catch {
      return { status: 404 };
    }
    const { bytes, reads } = await instancesOf<typeof server>(ctx).get(key).tile(tile, by);
    if (isAsked(file)) {
      if (!reads || !(await sees(reads))) return { status: 404 };
      const asked = ctx.state.map("asked");
      if (Date.now() - (asked.get(key) ?? 0) > MINUTE) asked.put(key, Date.now());
    }
    return {
      headers: {
        "content-type": "application/vnd.mapbox-vector-tile",
        "cache-control": "no-store",
      },
      body: bytes,
    };
  },

  // ---- a layer's --------------------------------------------------------------------------------
  /** Undefined when the file is another than the one it knows: it is to be given. `reads`: of an
   * answer, the files it is made of. */
  at(ctx, stamp: string, reads?: string[]) {
    if (ctx.state.get("stamp") !== stamp) return undefined;
    if (reads && ctx.state.get("reads")?.join("\n") !== reads.join("\n"))
      ctx.state.put("reads", reads);
    const layer = layerOf(ctx);
    const { rev, recent, problem, kinds, where } = layer;
    return {
      ...{ rev, recent: [...recent], ...kinds },
      ...(where && { box: where }),
      ...(problem && { problem }),
    };
  },
  /** An answer of `reads` is to come. Until it is there, and nothing else, who sees its tiles may
   * read both these and what the one before was made of. */
  expects: ({ state }, reads: string[]): void =>
    state.put("reads", [...new Set([...(state.get("reads") ?? []), ...reads])]),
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
  toWrite: (ctx): number => layerOf(ctx).toWrite,
  async alarm(ctx): Promise<void> {
    if (ctx.key === undefined) return;
    const { made, write } = await layerOf(ctx).woken(Date.now() + SPELL);
    const file = await instancesOf<typeof server>(ctx).main.fileOf(ctx.key);
    if (file === undefined) return;
    if (made) tell(ctx, file, made);
    if (write) ctx.emit({ unsaved: file } satisfies Unsaved);
  },

  /** `stamp`: only of that answer. Another may be of files that who asks may not read. */
  describe: (ctx, property?: string, stamp?: string) =>
    looked(ctx, stamp, () => layerOf(ctx).describe(property)),
  find: (ctx, query: Query, stamp?: string) =>
    looked(ctx, stamp, async () => {
      try {
        return await layerOf(ctx).find(query);
      } catch (e) {
        if (e instanceof Refused) return failed(e.code, e.data);
        throw e;
      }
    }),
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
  /** With the files that it may be of, when it is of an answer. */
  async tile(ctx, tile: Tile, by: string): Promise<{ bytes: Uint8Array; reads?: string[] }> {
    const before = ctx.state.get("reads");
    const bytes = await layerOf(ctx).tile(tile, by);
    const reads = [...new Set([...(before ?? []), ...(ctx.state.get("reads") ?? [])])];
    return { bytes, ...(reads.length && { reads }) };
  },
} satisfies ServerOf<object, typeof state>;

export const server = defineServer(methods, {
  state,
  workflows: { turn: TurnFlow },
});
