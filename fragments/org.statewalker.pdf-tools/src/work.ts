// The tasks themselves, on PDFs in memory. worker.ts runs them in a Worker of its own; the tests
// run them here.

import { Build } from "./build.js";
import { type Piece, Refused, type Task } from "./job.js";
import type { Limits } from "./limits.js";
import { pagesIn, rangesOf, written } from "./page-list.js";
import { Source } from "./source.js";

/** A file made, whole. */
export type Made = Omit<Piece, "last"> & { bytes: Uint8Array };

/** Does the task with `files` PDFs, each read when it is its turn; gives each file it makes to
 * `take`. Answers the pages of the first. Throws `Refused`. */
export async function work(
  task: Task,
  files: number,
  read: (file: number) => Promise<Uint8Array>,
  limits: Limits,
  take: (made: Made) => Promise<void>,
): Promise<number> {
  let made = 0;
  const open = async (file: number) => {
    const bytes = await read(file);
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

  const source = await open(0);
  const count = source.pages.length;
  if (task.do === "count") return count;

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
