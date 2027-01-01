// The drawings as their caller reaches them. The runtime half reads and writes the file, as it knows
// who may; the server part holds the drawing and changes it. One works on a file at a time.

import {
  Access,
  type AdapterLink,
  failed,
  isFailed,
  nameOf,
  provide,
  type Workspace,
} from "@statewalker/core.sdk";
import {
  type FileContent as Content,
  FileContent,
  type FileMove,
  FileMoves,
} from "@statewalker/system.files/api";
import {
  Drawings,
  type DrawingsApi,
  type Edited,
  EXTENSION,
  MAX_FILE,
  type NotMade,
  type NotOpened,
  type Opened,
  type Step,
  type TakenBack,
  TILES,
} from "./api.js";
import { HEAD } from "./model/file.js";
import type { server } from "./server.js";

const MB = 1_000_000;

/** What is done to a file comes one after another, whoever does it. */
const turns = new WeakMap<Workspace, Map<string, Promise<unknown>>>();
function inTurn<T>(workspace: Workspace, file: string, run: () => Promise<T>): Promise<T> {
  const files = turns.get(workspace) ?? new Map<string, Promise<unknown>>();
  turns.set(workspace, files);
  const mine = (files.get(file) ?? Promise.resolve()).then(run, run);
  const over = mine
    .catch(() => {})
    .then(() => {
      if (files.get(file) === over) files.delete(file);
    });
  files.set(file, over);
  return mine;
}

/** How a file is now: another text has another one. Undefined when there is no file. */
async function stampOf({ files, path }: Content) {
  const stats = await files.stats(path);
  if (stats?.kind !== "file") return undefined;
  return { stamp: `${stats.lastModified}-${stats.size}`, size: stats.size };
}

export function drawings(f: AdapterLink<typeof server>): DrawingsApi {
  const { workspace, caller } = f;
  const may = (file: string, what: "read" | "write") => {
    if (caller) workspace.require(Access).assert(file, what, { caller });
  };
  const contentOf = (file: string) => workspace.resource(file).require(FileContent);
  const isDrawing = (file: string) => file.toLowerCase().endsWith(EXTENSION);

  /** The drawing of `file`, as the file is now. */
  async function opened(file: string) {
    const name = nameOf(file);
    if (!isDrawing(file)) return failed("not-a-drawing", { file: name });
    const content = contentOf(file);
    const its = await stampOf(content);
    if (!its) return failed("not-found", { file: name });
    if (its.size > MAX_FILE)
      return failed("too-large", {
        file: name,
        size: Math.ceil(its.size / MB),
        max: MAX_FILE / MB,
      });
    const key = await f.server.keyOf(file);
    const drawing = f.instance(key).server;
    const now = await drawing.at(its.stamp);
    if (now) return { drawing, content, key, now };
    const text = (await content.text()) ?? "";
    const problem = await drawing.take(file, text, its.stamp);
    if (problem) return failed("unreadable", { file: name, ...problem });
    return { drawing, content, key, now: (await drawing.at(its.stamp)) as Omit<Opened, "tiles"> };
  }
  type Open = Exclude<Awaited<ReturnType<typeof opened>>, NotOpened>;

  const readable = async <T>(file: string, work: (its: Open) => Promise<T>) => {
    may(file, "read");
    return inTurn(workspace, file, async () => {
      const its = await opened(file);
      return isFailed(its) ? (its as NotOpened) : work(its as Open);
    });
  };
  /** The same, and what `work` changed is in the file before it is answered. */
  const writable = <T extends { changed: number }, F>(
    file: string,
    work: (its: Open["drawing"]) => Promise<T | F>,
  ) => {
    may(file, "write");
    return readable(file, async ({ drawing, content }) => {
      const answer = await work(drawing);
      if (isFailed(answer) || !(answer as T).changed) return answer;
      const { text, rev } = await drawing.text();
      await content.write(text);
      const its = await stampOf(content);
      if (its) await drawing.filed(rev, its.stamp);
      return answer;
    });
  };

  const edit = (file: string, steps: readonly Step[]) =>
    writable<Edited, NotMade>(file, async (drawing) => {
      const answer = await drawing.edit(file, steps);
      return isFailed(answer) ? (answer as NotMade) : { file, ...(answer as Omit<Edited, "file">) };
    });
  const back = (file: string, again: boolean) =>
    writable<TakenBack, never>(file, async (drawing) => ({
      file,
      ...(await drawing.undo(file, again)),
    }));

  return {
    async moved(moves) {
      if (caller) throw new Error("Only the runtime tells what moved");
      await f.server.moved([...moves]);
    },
    open: (file) => readable(file, async ({ key, now }) => ({ ...now, tiles: `${TILES}/${key}` })),
    read: (file, query) =>
      readable(file, async ({ drawing }) => ({ file, ...(await drawing.list(query)) })),
    edit,
    undo: (file) => back(file, false),
    redo: (file) => back(file, true),
    async create(file, steps) {
      may(file, "write");
      if (!isDrawing(file)) return failed("not-a-drawing", { file: nameOf(file) });
      const made = await inTurn(workspace, file, async () => {
        const content = contentOf(file);
        if (await content.exists()) return failed("exists", { file: nameOf(file) });
        // one that was here before is another drawing
        await f.server.forget(file);
        await content.write(`${HEAD}\n`);
        return undefined;
      });
      if (made) return made;
      if (!steps.length) return { file, changed: 0, ids: [] };
      const answer = await edit(file, steps);
      if (isFailed(answer)) await contentOf(file).remove();
      return answer as Edited | NotMade;
    },
  };
}

/** What each command moved so far. */
const moving = new WeakMap<object, FileMove[]>();
/** A drawing goes with its file: what can be taken back of it too. */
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
      if (moves) await ctx.workspace.requireFor(Drawings, undefined).moved(moves);
    },
  }),
});
