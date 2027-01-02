// The layers as their caller reaches them. The runtime half reads and writes the file, as it knows who
// may; the server part holds its shapes and changes them. One works on a file at a time.

import {
  Access,
  type AdapterLink,
  declare,
  type Failed,
  failed,
  isFailed,
  nameOf,
  provide,
  type Workspace,
} from "@statewalker/core.sdk";
import {
  AT_ONCE,
  Readings,
  stampOf,
  turnsOf,
  writeFrom,
  writeLast,
} from "@statewalker/geo.shape-tiles";
import { FileContent, type FileMove, FileMoves } from "@statewalker/system.files/api";
import {
  DEEPEST,
  type Edited,
  GeoLayers,
  type GeoLayersApi,
  ID,
  isAsked,
  isLayer,
  isTiles,
  LayerChanged,
  type Listed,
  MAX_FILE,
  type NotEdited,
  type NotOpened,
  type NotWritten,
  type Opened,
  type Params,
  type Question,
  TILES,
} from "./api.js";
import { describedTiles, openedTiles } from "./archives.js";
import { Answers, askingOf } from "./asked.js";
import type { server } from "./server.js";

const MB = 1_000_000;

/** Who reads a large file now. */
const readers = new WeakMap<Workspace, Readings>();
function readingsOf(workspace: Workspace): Readings {
  const its = readers.get(workspace) ?? new Readings(ID);
  readers.set(workspace, its);
  return its;
}

/** What is asked in SQL now. */
const asking = new WeakMap<Workspace, Answers>();
function answersOf(workspace: Workspace): Answers {
  const its = asking.get(workspace) ?? new Answers();
  asking.set(workspace, its);
  return its;
}
/** So long an answer is waited for, in ms: by a page, which is told later, and by who asks once. */
const SOON = 2000;
const PATIENT = 25_000;

/** Said by an instance whose file is to be written. */
export interface Unsaved {
  unsaved: string;
}
export const isUnsaved = (event: unknown): event is Unsaved =>
  typeof (event as Unsaved | null)?.unsaved === "string";

type Layer = ReturnType<AdapterLink<typeof server>["instance"]>["server"];

/** What the runtime itself asks for: what was changed in a large file is written into it. */
export const Files = declare(ID).adapter<{ save(file: string): Promise<void> }>("files");

function opening(f: AdapterLink<typeof server>) {
  const { workspace, caller } = f;
  const [turns, readings] = [turnsOf(workspace), readingsOf(workspace)];
  const may = (file: string, what: "read" | "write") => {
    if (caller) workspace.require(Access).assert(file, what, { caller });
  };

  /** The layer of `file`, as the file is now. */
  async function opened(file: string) {
    const name = nameOf(file);
    if (!isLayer(file)) return failed("not-a-layer", { file: name });
    const content = workspace.resource(file).require(FileContent);
    const its = await stampOf(content);
    if (!its) return failed("not-found", { file: name });
    if (its.size > MAX_FILE)
      return failed("too-large", {
        file: name,
        size: Math.ceil(its.size / MB),
        max: MAX_FILE / MB,
      });
    const key = await f.server.keyOf(file);
    const layer = f.instance(key).server;
    const going = readings.of(key);
    if (going && "done" in going) return failed("reading", { file: name, done: going.done });
    if (going) return failed("unreadable", { file: name, line: 1, reason: going.reason });
    const { stamp } = its;
    let now = await layer.at(stamp);
    if (!now) {
      const told = async (read: boolean) => {
        const now = read ? await layer.at(stamp) : { rev: 0 };
        if (now) workspace.publish(LayerChanged, { file, rev: now.rev, tiles: [] });
      };
      if (!(await readings.take(key, layer, content, file, its, told)))
        return failed("reading", { file: name, done: 0 });
      now = await layer.at(stamp);
    }
    // it was written while it was read: the next who asks finds it so
    if (!now) return failed("reading", { file: name, done: 0 });
    if (now.problem) return failed("unreadable", { file: name, ...now.problem });
    return { layer, content, key, stamp, now };
  }
  type Open = Exclude<Awaited<ReturnType<typeof opened>>, NotOpened>;

  /** The layer of what `file` is asked, as the files it reads are now. */
  async function answered(file: string, params: Params, ms: number) {
    const answers = answersOf(workspace);
    const reading = failed("reading", { file: nameOf(file), done: 0 });
    const until = Date.now() + ms;
    // a file may change while it is asked
    for (let tries = 0; tries < 5; tries++) {
      const question = await askingOf(workspace, caller, file, params);
      if (isFailed(question)) return question as NotOpened;
      const its = question as Exclude<typeof question, NotOpened>;
      const { stamp, reads } = its;
      const key = await f.server.keyOf(file, { values: its.values });
      const layer = f.instance(key).server;
      let now = await layer.at(stamp, reads);
      if (!now) {
        const tell = () => workspace.publish(LayerChanged, { file, rev: 0, tiles: [] });
        const taken = () =>
          answers.take(key, layer, file, its, until - Date.now(), tell, () =>
            f.server.answered(key),
          );
        if (!answers.failure(key, stamp) && !(await taken())) return reading;
        const why = answers.failure(key, stamp);
        if (why) return why;
        now = await layer.at(stamp, reads);
      }
      if (!now) continue;
      if (now.problem) {
        const { line, reason } = now.problem;
        return failed("no-answer", { file: nameOf(file), reason: `row ${line - 1}: ${reason}` });
      }
      return { layer, key, now, stamp };
    }
    return reading;
  }

  const readable = async <T>(
    file: string,
    work: (its: Pick<Open, "layer" | "key" | "now" | "stamp">) => Promise<T>,
    { params = {}, ms = PATIENT }: { params?: Params; ms?: number } = {},
  ) => {
    may(file, "read");
    if (isAsked(file)) {
      const its = await answered(file, params, ms);
      return isFailed(its) ? (its as NotOpened) : work(its as Open);
    }
    // what is only looked at keeps nobody from the file
    const its = await turns.take(file, () => opened(file));
    return isFailed(its) ? (its as NotOpened) : work(its as Open);
  };
  const inTurn = <T>(file: string, work: (its: Open) => Promise<T>) =>
    turns.take(file, async () => {
      const its = await opened(file);
      return isFailed(its) ? (its as NotOpened) : work(its as Open);
    });
  /** Writes what the file doesn't have yet. What somebody else wrote into it since `stamp` is taken
   * over first; answers why it can't be. */
  const written = async (file: string, { layer, content, stamp }: Open) => {
    const changed = () => workspace.resource(file).changed();
    for (let at = stamp; !(await writeFrom(layer, content, at, changed, ID)); ) {
      const again = await opened(file);
      if (isFailed(again)) return again as NotOpened;
      at = (again as Open).stamp;
    }
    return undefined;
  };
  /** What `work` changed is in the file before it is answered, unless that is large. */
  const writable = <F extends Failed<string, unknown> = never>(
    file: string,
    work: (layer: Layer) => Promise<Omit<Edited, "file"> | F>,
  ): Promise<Edited | F | NotWritten> => {
    may(file, "write");
    if (isAsked(file)) return Promise.resolve(failed("an-answer", { file: nameOf(file) }));
    if (isTiles(file)) return Promise.resolve(failed("only-tiles", { file: nameOf(file) }));
    return inTurn(file, async (its) => {
      const said = await work(its.layer);
      if (isFailed(said)) return said as F;
      const { changed, ids } = said as Omit<Edited, "file">;
      const answer: Edited = { file, changed, ids };
      if (!answer.changed || (await its.layer.toWrite()) > AT_ONCE) return answer;
      return (await written(file, its)) ?? answer;
    });
  };
  const save = async (file: string) => {
    if (caller) throw new Error("Only the runtime writes what was changed");
    await inTurn(file, async (its) => {
      if (await its.layer.toWrite()) await written(file, its);
    });
  };
  const moved = async (moves: readonly FileMove[]) => {
    if (caller) throw new Error("Only the runtime tells what moved");
    for (const { file, key } of await f.server.moved([...moves]))
      await turns.take(file, async () => {
        const its = workspace.resource(file);
        const layer = f.instance(key).server;
        await writeLast(layer, its.require(FileContent), () => its.changed(), ID);
        await f.server.dropped(key);
      });
  };
  return { may, readable, writable, save, moved };
}

export const files = (f: AdapterLink<typeof server>) => ({ save: opening(f).save });

/** An answer may be another one by now, of other files: what is asked of it says which. */
const stampOfAnswer = (file: string, stamp: string) => (isAsked(file) ? stamp : undefined);
const changing = (file: string) => failed("reading", { file: nameOf(file), done: 0 });

export function layers(f: AdapterLink<typeof server>): GeoLayersApi {
  const { may, readable, writable, moved } = opening(f);
  const { workspace } = f;
  return {
    open(file, params) {
      if (isTiles(file)) {
        may(file, "read");
        return openedTiles(workspace, file, async () => `${TILES}/${await f.server.keyOf(file)}`);
      }
      return readable(
        file,
        async ({ key, now }): Promise<Opened> => {
          const { problem: _, ...its } = now;
          return { ...its, tiles: `${TILES}/${key}`, deepest: DEEPEST };
        },
        { params, ms: SOON },
      );
    },
    async question(file) {
      may(file, "read");
      const its = isAsked(file) ? await askingOf(f.workspace, f.caller, file) : undefined;
      if (!its || isFailed(its)) return undefined;
      const { names, reads } = its as Question;
      return { names, reads };
    },
    describe(file, property, params) {
      if (isTiles(file)) {
        may(file, "read");
        return describedTiles(workspace, file);
      }
      return readable(
        file,
        async ({ layer, stamp }) => {
          const its = await layer.describe(property, stampOfAnswer(file, stamp));
          return its ? { file, ...its } : changing(file);
        },
        { params },
      );
    },
    async find(file, query, params) {
      if (isTiles(file)) {
        may(file, "read");
        return failed("only-tiles", { file: nameOf(file) });
      }
      return readable(
        file,
        async ({ layer, stamp }) => {
          const found = await layer.find(query, stampOfAnswer(file, stamp));
          if (!found) return changing(file);
          return isFailed(found)
            ? (found as Failed<"too-many", { max: number }>)
            : { file, ...(found as Omit<Listed, "file">) };
        },
        { params },
      );
    },
    change: (file, changes) =>
      writable<NotEdited>(file, (layer) => layer.edit(file, changes) as Promise<never>),
    undo: (file) => writable<never>(file, (layer) => layer.undo(file, false)),
    redo: (file) => writable<never>(file, (layer) => layer.undo(file, true)),
    moved,
  };
}

/** What each command moved so far. */
const moving = new WeakMap<object, FileMove[]>();
/** A layer goes with its file: its tiles keep their address. Where a moved file counts as written
 * anew, it is read again. */
export const followMoves = provide(FileMoves, {
  level: "workspace",
  create: () => ({
    moved(move, ctx) {
      const moves = moving.get(ctx);
      if (moves) moves.push(move);
      else moving.set(ctx, [move]);
    },
    async settled(ctx) {
      const moves = moving.get(ctx);
      moving.delete(ctx);
      if (moves) await ctx.workspace.requireFor(GeoLayers, undefined).moved(moves);
    },
  }),
});
