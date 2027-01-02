// The tasks themselves, on PDFs in memory. worker.ts runs them in a Worker of its own; the tests
// run them here.

import { Build } from "./build.js";
import { compress, saved } from "./compress.js";
import { fieldsOf, fill, signed, unsign } from "./forms.js";
import { type Piece, Refused, type Task } from "./job.js";
import { type Codec, type Jpeg, jpegOf } from "./jpeg.js";
import { layText, type TextOfPage } from "./layer.js";
import type { Limits } from "./limits.js";
import { pagesIn, rangesOf, written } from "./page-list.js";
import { Album } from "./pictures.js";
import { protect } from "./protect.js";
import { Source } from "./source.js";
import { stamp } from "./stamp.js";

/** A file made, whole. */
export type Made = Omit<Piece, "last"> & { bytes: Uint8Array };

/** What some tasks need: compiled WebAssembly, and a font with many letters. */
export type Tools = { codec?: Codec; font?: Uint8Array };
/** A result is given when it is at least this much smaller. */
const WORTH = 0.97;

/** Does the task with `files` PDFs, each read when it is its turn; gives each file it makes to
 * `take`. Answers the pages of the first. Throws `Refused`. */
export async function work(
  task: Task,
  files: number,
  read: (file: number) => Promise<Uint8Array>,
  limits: Limits,
  take: (made: Made) => Promise<void>,
  tools: Tools = {},
): Promise<number> {
  let made = 0;
  /** The bytes of the file opened last. */
  let before = 0;
  let codec: Promise<Jpeg> | undefined;
  const jpeg = () => {
    if (!tools.codec) throw new Error("No codec was given");
    codec ??= jpegOf(tools.codec);
    return codec;
  };
  const open = async (file: number) => {
    const bytes = await read(file);
    before = bytes.length;
    try {
      return await Source.open(bytes, limits);
    } catch (e) {
      if (e instanceof Refused) e.file = file;
      throw e;
    }
  };
  const give = async (part: number, build: Build, pages: string, count: number) => {
    const bytes = await build.bytes();
    made += bytes.length;
    if (made > limits.made) throw new Refused("too-large");
    await take({ part, pages, count, bytes });
  };
  /** A failure in a file's own objects is the file's. */
  const adding = (file: number, add: () => void) => {
    try {
      add();
    } catch (e) {
      const why = e instanceof Refused ? e : new Refused("damaged");
      why.file = file;
      throw why;
    }
  };

  if (task.do === "merge") {
    const build = await Build.start();
    let count = 0;
    for (let file = 0; file < files; file++) {
      // the one before is let go
      const source = await open(file);
      const pages = source.pages.map((_, i) => i);
      count += pages.length;
      if (count > limits.pages) throw new Refused("too-large");
      adding(file, () => build.add(source, pages, { title: task.names[file] ?? "" }));
    }
    await give(0, build, written(Array.from({ length: count }, (_, i) => i + 1)), count);
    return count;
  }

  if (task.do === "bind") {
    const album = await Album.start();
    for (let file = 0; file < files; file++)
      try {
        await album.add(await read(file), task.paper);
      } catch (e) {
        if (e instanceof Refused) e.file = file;
        throw e;
      }
    const bytes = await saved(album.document);
    if (bytes.length > limits.made) throw new Refused("too-large");
    await take({ part: 0, pages: files > 1 ? `1-${files}` : "1", count: files, bytes });
    return files;
  }
  if (task.do === "draw" || task.do === "unlock" || task.do === "redact")
    throw new Error("That is done by another Worker");

  const source = await open(0);
  let count = source.pages.length;
  if (task.do === "count") return count;

  if (task.do === "compress" || task.do === "lock") {
    const bytes =
      task.do === "lock" ? await protect(source, task) : await compress(source, task.level, jpeg);
    if (task.do === "compress" && bytes.length > before * WORTH) throw new Refused("no-gain");
    if (bytes.length > limits.made) throw new Refused("too-large");
    await take({
      part: 0,
      pages: written(Array.from({ length: count }, (_, i) => i + 1)),
      count,
      bytes,
    });
    return count;
  }

  if (task.do === "fields" || task.do === "fill" || task.do === "stamp" || task.do === "layer") {
    const all = written(Array.from({ length: count }, (_, i) => i + 1));
    const was = signed(source);
    const said = was ? { signed: true } : {};
    if (task.do === "fields") {
      const fields = fieldsOf(source).map((its) => its.said);
      await take({ part: 0, pages: all, count, bytes: new Uint8Array(1), fields, ...said });
      return count;
    }
    if (was) unsign(source);
    if (task.do === "layer") {
      const pages = JSON.parse(new TextDecoder().decode(await read(1))) as TextOfPage[];
      count = layText(source, pages);
      if (!count) throw new Refused("no-text");
    } else if (task.do === "fill") {
      if (!tools.font) throw new Error("No font was given");
      await fill(source, task.answers, task.fixed, tools.font);
    } else {
      const picture = files > 1 ? await read(1) : undefined;
      try {
        await stamp(source, task, picture);
      } catch (e) {
        if (e instanceof Refused && e.reason === "bad-picture") e.file = 1;
        throw e;
      }
    }
    const bytes = await saved(source.document);
    if (bytes.length > limits.made) throw new Refused("too-large");
    await take({ part: 0, pages: all, count, bytes, ...said });
    return count;
  }

  if (task.do === "split") {
    const { every = 1, ranges } = task;
    const parts =
      ranges === undefined
        ? Array.from({ length: Math.ceil(count / every) }, (_, i) =>
            Array.from({ length: Math.min(every, count - i * every) }, (_, j) => i * every + j + 1),
          )
        : rangesOf(ranges, count, limits.pages);
    if (parts.length > limits.parts) throw new Refused("too-large");
    for (const [i, pages] of parts.entries()) {
      const build = await Build.start();
      adding(0, () => {
        build.add(
          source,
          pages.map((n) => n - 1),
        );
        build.describe(source);
      });
      await give(i, build, written(pages), pages.length);
    }
    return count;
  }

  const list = (pages: string) => pagesIn(pages, count, limits.pages);
  const out = new Set(task.remove === undefined ? [] : list(task.remove));
  const pages = (task.pages === undefined ? list("1-") : list(task.pages)).filter(
    (n) => !out.has(n),
  );
  if (!pages.length) throw new Refused("nothing-left");
  const turned = task.turned === undefined ? undefined : new Set(list(task.turned));
  const build = await Build.start();
  adding(0, () => {
    build.add(
      source,
      pages.map((n) => n - 1),
      { turn: (at) => (!turned || turned.has(at + 1) ? (task.turn ?? 0) : 0) },
    );
    build.describe(source);
  });
  await give(0, build, written(pages), pages.length);
  return count;
}
