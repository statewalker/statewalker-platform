// The drawings as their caller reaches them. The runtime half reads and writes the file, as it knows
// who may; the server part holds the drawing and changes it. One works on a file at a time.

import {
  Access,
  type AdapterLink,
  declare,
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
  DrawingChanged,
  type DrawingFormatApi,
  Drawings,
  type DrawingsApi,
  type Edited,
  EXTENSION,
  hasShapes,
  ID,
  type Listed,
  MAX_FILE,
  MAX_SHAPES,
  type NotMade,
  type NotOpened,
  type Opened,
  PICTURE,
  PICTURES,
  SHAPES,
  type Step,
  type TakenBack,
  TILES,
  type TooManyAtOnce,
} from "./api.js";
import { digestOf, draftOf, formatOf, help } from "./formats.js";
import type { Drop, Lifted, Look, Made, Press, Taken } from "./hand.js";
import { HEAD } from "./model/file.js";
import type { Grab, Keys } from "./model/gestures.js";
import type { Box, Point } from "./model/matrix.js";
import type { Reach } from "./model/reach.js";
import { othersOf } from "./others.js";
import type { server } from "./server.js";
import { TAIL as CLOSES, HEAD as OPENS } from "./shapes/geojson.js";
import type { Touched } from "./store.js";

const MB = 1_000_000;
/** A GeoJSON file is read in pieces of this size. */
const PIECE = 4 * MB;
/** One up to this size is read while its reader waits. */
const WAITED = 8 * MB;
/** And one up to this size is written again before a change is answered: a larger one some seconds
 * after the last change (src/shapes/store.ts). */
const AT_ONCE = 2 * MB;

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

/** The text of a file as it is in its storage, and its stamp. What the resource keeps of it is older
 * when somebody else wrote it, such as git: nobody may have told the workspace yet. */
async function textOf(content: Content): Promise<{ text: string; stamp: string } | undefined> {
  const { files, path } = content;
  for (let tries = 0; ; tries++) {
    const its = await stampOf(content);
    if (!its) return undefined;
    const decoder = new TextDecoder();
    let text = "";
    for await (const chunk of files.read(path)) text += decoder.decode(chunk, { stream: true });
    text += decoder.decode();
    // one that is written just now is read again; in the end the next call finds another stamp
    if (tries > 2 || (await stampOf(content))?.stamp === its.stamp)
      return { text, stamp: its.stamp };
  }
}
/** Whether the file is as it was at `stamp`. */
const isStill = async (content: Content, stamp: string) =>
  (await stampOf(content))?.stamp === stamp;

/** Said by an instance whose file is to be written. */
export interface Unsaved {
  unsaved: string;
}
export const isUnsaved = (event: unknown): event is Unsaved =>
  typeof (event as Unsaved | null)?.unsaved === "string";

type Dropped = Edited & { rev: number };
/** What the fragment's own views ask for besides: a hand on the drawing (src/hand.ts). */
export interface HandsApi {
  press(
    file: string,
    on: Press,
  ): Promise<(Omit<Taken, "lifted"> & { lifted?: Lifted }) | NotOpened>;
  reach(file: string, grab: Grab, keys: Keys): Promise<{ reach?: Reach } | NotOpened>;
  /** `rev`: the change it is, which the tiles have to show before the page forgets what it drew. */
  drop(file: string, drop: Drop): Promise<Dropped | NotOpened | NotMade>;
  /** Makes what a page drew by itself: a text, a path. */
  make(file: string, what: Made): Promise<Dropped | NotOpened | NotMade>;
  /** What is selected of `ids`, and the list of all when it is another than at `rev`. */
  look(file: string, ids: readonly string[], rev?: number): Promise<Look | NotOpened>;
  within(
    file: string,
    box: Box,
    inGroup?: string,
  ): Promise<{ ids: string[] } | NotOpened | TooManyAtOnce>;
  /** The ink that an eraser comes over (src/hand.ts). */
  rubbed(file: string, way: readonly Point[], by: number): Promise<{ ids: string[] } | NotOpened>;
  /** Goes into group `id` at a place: what is taken there then. */
  enter(file: string, id: string, at: Point, zoom: number): Promise<{ id?: string } | NotOpened>;
  /** What was changed in a large file is written into it: asked by the runtime itself. */
  save(file: string): Promise<void>;
}
export const Hands = declare(ID).adapter<HandsApi>("hands");

type Drawing = ReturnType<AdapterLink<typeof server>["instance"]>["server"];

/** Files that are read while nobody waits for them, and how far that is, in percent. */
const readings = new WeakMap<Workspace, Map<string, number>>();
/** Why the storage did not give one: told for so long, in ms, then it is read again. Each time that
 * fails it is twice as long, up to `SELDOM`. */
const TOLD = 5000;
const SELDOM = 300_000;
const failures = new WeakMap<
  Workspace,
  Map<string, { reason: string; until: number; n: number }>
>();

/** Gives a GeoJSON file to its instance, piece by piece. */
async function readInto(
  drawing: Drawing,
  { files, path }: Content,
  file: string,
  { stamp, size }: { stamp: string; size: number },
  far?: (done: number) => void,
): Promise<void> {
  await drawing.begin();
  for (let at = 0; ; ) {
    let answer: Awaited<ReturnType<Drawing["more"]>>;
    if (at < size) {
      const length = Math.min(PIECE, size - at);
      const bytes = new Uint8Array(length);
      let had = 0;
      for await (const chunk of files.read(path, { start: at, length })) {
        bytes.set(chunk.subarray(0, length - had), had);
        had += chunk.length;
      }
      if (had < length) throw new Error(`"${file}" became shorter while it was read`);
      far?.(Math.floor((100 * at) / size));
      answer = await drawing.more(file, bytes, at);
      at += length;
    } else {
      answer = await drawing.end(stamp);
      if (!("again" in answer) && !("reason" in answer)) return;
    }
    if ("reason" in answer) return drawing.wrong(stamp, answer);
    if (answer.again) at = 0;
  }
}

/** Writes what a GeoJSON file's instance has into it, beside it first: nobody finds half a file.
 * False when somebody else wrote the file since `stamp`: that stays. */
async function writeFrom(
  drawing: Drawing,
  content: Content,
  stamp: string,
  changed: () => void,
): Promise<boolean> {
  const { files, path } = content;
  const partial = path.replace(/[^/]*$/, (name) => `.${name}.part`);
  const encoder = new TextEncoder();
  let page = await drawing.page();
  const { edits } = page;
  await files.write(
    partial,
    (async function* () {
      for (;;) {
        yield encoder.encode(page.text);
        if (page.next === undefined) return;
        page = await drawing.page(page.next);
      }
    })(),
  );
  if (!(await isStill(content, stamp))) {
    await files.remove(partial);
    return false;
  }
  if (!(await files.move(partial, path))) throw new Error(`"${path}" can't be written`);
  changed();
  const its = await stampOf(content);
  if (its) await drawing.filed(edits, its.stamp);
  return true;
}

/** What the name of a file that holds a drawing ends with; undefined for another file. */
const endingOf = (workspace: Workspace, file: string) =>
  [EXTENSION, SHAPES].find((ending) => file.toLowerCase().endsWith(ending)) ??
  formatOf(workspace, file)?.extension;

/** Writes what changed into a file of another format; false as in `writeFrom`. */
async function patch(
  format: DrawingFormatApi,
  drawing: Drawing,
  content: Content,
  stamp: string,
): Promise<boolean> {
  const { objects, known, rev } = await drawing.objects();
  const was = await textOf(content);
  if (was?.stamp !== stamp) return false;
  const now = format.write(was.text, known, objects, draftOf(objects));
  if (now.text !== was.text) {
    if (!(await isStill(content, stamp))) return false;
    await content.write(now.text);
  }
  const its = await stampOf(content);
  const read = format.read(now.text, help, now.known);
  if (its && "objects" in read)
    await drawing.patched(rev, its.stamp, read, await digestOf(now.text));
  return true;
}

/** The drawings by their files, for whoever calls. */
function filed(f: AdapterLink<typeof server>) {
  const { workspace, caller } = f;
  const may = (file: string, what: "read" | "write") => {
    if (caller) workspace.require(Access).assert(file, what, { caller });
  };
  const contentOf = (file: string) => workspace.resource(file).require(FileContent);
  const isDrawing = (file: string) => !!endingOf(workspace, file);

  const others = othersOf(workspace);
  /** Asks the fragments whose objects changed what became of them: the change that this is. */
  const completed = async (
    drawing: Drawing,
    file: string,
    changed: readonly Touched[],
    own: boolean,
  ) => drawing.complete(file, await others.complete(await drawing.others(), changed), own);

  /** The drawing of `file`, as the file is now. */
  async function opened(file: string) {
    const name = nameOf(file);
    if (!isDrawing(file)) return failed("not-a-drawing", { file: name });
    const content = contentOf(file);
    const its = await stampOf(content);
    if (!its) return failed("not-found", { file: name });
    const max = hasShapes(file) ? MAX_SHAPES : MAX_FILE;
    if (its.size > max)
      return failed("too-large", { file: name, size: Math.ceil(its.size / MB), max: max / MB });
    const key = await f.server.keyOf(file);
    const drawing = f.instance(key).server;
    const all = readings.get(workspace) ?? new Map<string, number>();
    readings.set(workspace, all);
    const done = all.get(key);
    if (done !== undefined) return failed("reading", { file: name, done });
    const failure = failures.get(workspace)?.get(key);
    if (failure && failure.until > Date.now())
      return failed("unreadable", { file: name, line: 1, reason: failure.reason });
    let { stamp } = its;
    let now = await drawing.at(its.stamp, others.kinds);
    if (!now && hasShapes(file)) {
      const told = async () => {
        const now = await drawing.at(stamp);
        if (now) workspace.publish(DrawingChanged, { file, rev: now.rev, slots: 1, tiles: [] });
      };
      if (its.size > WAITED) {
        all.set(key, 0);
        void readInto(drawing, content, file, its, (done) => all.set(key, done))
          .then(() => failures.get(workspace)?.delete(key))
          .catch((e) => {
            console.error(`${ID}: a file was not read:`, e);
            // the storage failed, not the file: it is tried again
            const failed = failures.get(workspace) ?? new Map();
            failures.set(workspace, failed);
            const n = (failure?.n ?? 0) + 1;
            const wait = Math.min(SELDOM, TOLD * 2 ** (n - 1));
            failed.set(key, { reason: String(e?.message ?? e), until: Date.now() + wait, n });
            // a page that shows it says why, and asks again when it may
            const again = () =>
              workspace.publish(DrawingChanged, { file, rev: 0, slots: 1, tiles: [] });
            setTimeout(again, wait + 10);
            return again;
          })
          .then(async (failed) => {
            all.delete(key);
            if (typeof failed === "function") failed();
            else await told();
          })
          .catch(() => {});
        return failed("reading", { file: name, done: 0 });
      }
      await readInto(drawing, content, file, its);
      await told();
      now = await drawing.at(stamp);
    }
    if (now?.problem) return failed("unreadable", { file: name, ...now.problem });
    if (!now) {
      const read = await textOf(content);
      if (!read) return failed("not-found", { file: name });
      const { text } = read;
      stamp = read.stamp;
      const format = formatOf(workspace, file);
      let problem: { line: number; reason: string } | undefined;
      if (format) {
        const digest = await digestOf(text);
        const read = format.read(text, help, await drawing.known(digest));
        if ("objects" in read) await drawing.bring(file, read, stamp, digest);
        else problem = read;
      } else problem = await drawing.take(file, text, stamp);
      if (problem) return failed("unreadable", { file: name, ...problem });
      now = await drawing.at(its.stamp, others.kinds);
    }
    if (now?.unasked) {
      await completed(drawing, file, now.unasked, false);
      now = await drawing.at(stamp, others.kinds);
    }
    return { drawing, content, key, stamp, now: now as Omit<Opened, "tiles" | "picture"> };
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
    /** What other fragments make of it is taken back with it. */
    own = true,
  ) => {
    may(file, "write");
    return readable(file, async ({ drawing, content, stamp }) => {
      const said = await work(drawing);
      if (isFailed(said) || !(said as T).changed) return said;
      const { others: touched, ...answer } = said as T & { others?: Touched[]; rev?: number };
      if (touched) {
        const { rev } = await completed(drawing, file, touched, own);
        if (answer.rev !== undefined) Object.assign(answer, { rev });
      }
      if (hasShapes(file) && (await drawing.toWrite()) > AT_ONCE) return answer as unknown as T;
      const not = await written(file, drawing, content, stamp);
      return (not ?? answer) as T | NotOpened;
    });
  };

  /** Writes what the file doesn't have yet. What somebody else wrote into it since `stamp` is taken
   * over first; answers why it can't be. */
  const written = async (
    file: string,
    drawing: Drawing,
    content: Content,
    stamp: string,
  ): Promise<NotOpened | undefined> => {
    const format = formatOf(workspace, file);
    const put = async (stamp: string): Promise<boolean> => {
      if (hasShapes(file))
        return writeFrom(drawing, content, stamp, () => workspace.resource(file).changed());
      if (format) return patch(format, drawing, content, stamp);
      const { text, rev } = await drawing.text();
      if (!(await isStill(content, stamp))) return false;
      await content.write(text);
      const its = await stampOf(content);
      if (its) await drawing.filed(rev, its.stamp);
      return true;
    };
    for (let at = stamp; !(await put(at)); ) {
      const again = await opened(file);
      if (isFailed(again)) return again as NotOpened;
      at = (again as Open).stamp;
    }
    return undefined;
  };
  /** What is not in a GeoJSON file yet. */
  const save = async (file: string) => {
    if (caller) throw new Error("Only the runtime writes what was changed");
    await readable(file, async ({ drawing, content, stamp }) => {
      if (await drawing.toWrite()) await written(file, drawing, content, stamp);
    });
  };

  return { may, contentOf, isDrawing, readable, writable, save, others };
}

export function hands(f: AdapterLink<typeof server>): HandsApi {
  const { readable, writable, save } = filed(f);
  const changing = (file: string, work: (drawing: Drawing) => Promise<unknown>) =>
    writable<Dropped, NotMade>(file, async (drawing) => {
      const answer = await work(drawing);
      return isFailed(answer)
        ? (answer as NotMade)
        : { file, ...(answer as Omit<Dropped, "file">) };
    });
  return {
    save,
    press: (file, on) => readable(file, ({ drawing }) => drawing.press(on)),
    reach: (file, grab, keys) =>
      readable(file, async ({ drawing }) => {
        const reach = await drawing.reach(grab, keys);
        return reach ? { reach } : {};
      }),
    drop: (file, drop) => changing(file, (drawing) => drawing.drop(file, drop)),
    make: (file, what) => changing(file, (drawing) => drawing.make(file, what)),
    look: (file, ids, rev) => readable(file, ({ drawing }) => drawing.look(ids, rev)),
    within: (file, box, inGroup) =>
      readable(file, async ({ drawing }) => {
        const ids = await drawing.within(box, inGroup);
        return isFailed(ids) ? (ids as TooManyAtOnce) : { ids: ids as string[] };
      }),
    rubbed: (file, way, by) =>
      readable(file, async ({ drawing }) => ({ ids: await drawing.rubbed(way, by) })),
    enter: (file, group, at, zoom) =>
      readable(file, async ({ drawing }) => {
        const id = await drawing.enter(group, at, zoom);
        return id ? { id } : {};
      }),
  };
}

export function drawings(f: AdapterLink<typeof server>): DrawingsApi {
  const { workspace, caller } = f;
  const { may, contentOf, isDrawing, readable, writable, others } = filed(f);

  const edit = (file: string, steps: readonly Step[]) =>
    writable<Edited, NotMade>(file, async (drawing) => {
      const wrong = await others.check(steps, async (ids) => {
        const listed = await drawing.list({ ids, rows: ids.length });
        return isFailed(listed) ? [] : (listed as Listed).objects.map(({ object }) => object);
      });
      if (wrong) return wrong;
      const answer = await drawing.edit(file, steps);
      return isFailed(answer) ? (answer as NotMade) : { file, ...(answer as Omit<Edited, "file">) };
    });
  const back = (file: string, again: boolean) =>
    writable<TakenBack, never>(
      file,
      async (drawing) => ({ file, ...(await drawing.undo(file, again)) }),
      false,
    );

  return {
    async moved(moves) {
      if (caller) throw new Error("Only the runtime tells what moved");
      await f.server.moved([...moves]);
    },
    open: (file) =>
      readable(file, async ({ key, now }) => ({
        ...now,
        tiles: `${TILES}/${key}`,
        picture: `${PICTURES}/${key}`,
      })),
    read: (file, query) =>
      readable(file, async ({ drawing }) => {
        const answer = await drawing.list(query);
        return isFailed(answer)
          ? (answer as TooManyAtOnce)
          : { file, ...(answer as Omit<Listed, "file">) };
      }),
    edit,
    svg: (file) => readable(file, ({ drawing }) => drawing.svg() as Promise<string>),
    undo: (file) => back(file, false),
    redo: (file) => back(file, true),
    async saveSvg(file, to) {
      if (to !== undefined && !to.toLowerCase().endsWith(PICTURE))
        return failed("not-svg", { file: nameOf(to) });
      const svg = await readable(file, ({ drawing }) => drawing.svg());
      if (isFailed(svg)) return svg as NotOpened;
      const stem = file.slice(0, -(endingOf(workspace, file) as string).length);
      for (let i = 1; ; i++) {
        const own = to ?? `${stem}${i > 1 ? `-${i}` : ""}${PICTURE}`;
        may(own, "write");
        const wrote = await inTurn(workspace, own, async () => {
          const content = contentOf(own);
          if (await content.exists()) return false;
          await content.write(svg as string);
          return true;
        });
        if (wrote) return { file: own };
        if (to !== undefined) return failed("exists", { file: nameOf(to) });
      }
    },
    async create(file, steps) {
      may(file, "write");
      if (!isDrawing(file)) return failed("not-a-drawing", { file: nameOf(file) });
      const made = await inTurn(workspace, file, async () => {
        const content = contentOf(file);
        if (await content.exists()) return failed("exists", { file: nameOf(file) });
        // one that was here before is another drawing
        await f.server.forget(file);
        const empty = hasShapes(file) ? `${OPENS}\n${CLOSES}\n` : `${HEAD}\n`;
        await content.write(formatOf(workspace, file)?.empty ?? empty);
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
