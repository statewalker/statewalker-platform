// The file of an instance, for the runtime half of a fragment: it may read and write it, as it knows
// who asks. The file is given to the instance and written from it piece by piece, and what somebody
// else wrote meanwhile is never lost.

import type { FilesApi } from "@statewalker/webrun-files";

const MB = 1_000_000;
/** A file is read in pieces of this size. */
const PIECE = 4 * MB;
/** One up to this size is read while its reader waits. */
const WAITED = 8 * MB;
/** And one up to this size is written again before a change is answered: a larger one some seconds
 * after the last change (`Answer`, tables.ts). */
export const AT_ONCE = 2 * MB;
/** Why the storage did not give one: told for so long, in ms, then it is read again. Each time that
 * fails it is twice as long, up to `SELDOM`. */
const TOLD = 5000;
const SELDOM = 300_000;

/** Where a file is: its storage, and its path there. */
export interface Stored {
  readonly files: FilesApi;
  readonly path: string;
}
/** How a file is at some moment: another text has another stamp. */
export interface Stamp {
  stamp: string;
  size: number;
}
type Problem = { line: number; reason: string };
/** What the instance of a file answers: `ShapeTables` behind the fragment's server part. */
export interface Instance {
  begin(): Promise<void>;
  /** The bytes from `at` on. `again`: all of it is to be given from its start. */
  more(file: string, bytes: Uint8Array, at: number): Promise<{ again?: true } | Problem>;
  end(stamp: string): Promise<{ again?: true } | Problem>;
  wrong(stamp: string, problem: Problem): Promise<void>;
  page(from?: number): Promise<{ text: string; edits: number; next?: number }>;
  filed(edits: number, stamp: string): Promise<void>;
}

/** What is done to a file comes one after another, whoever does it. */
export class Turns {
  readonly #files = new Map<string, Promise<unknown>>();

  take<T>(file: string, run: () => Promise<T>): Promise<T> {
    const files = this.#files;
    const mine = (files.get(file) ?? Promise.resolve()).then(run, run);
    const over = mine
      .catch(() => {})
      .then(() => {
        if (files.get(file) === over) files.delete(file);
      });
    files.set(file, over);
    return mine;
  }
}

const turns = new WeakMap<object, Turns>();
/** The turns of a workspace's files, the same for every fragment that writes them: two that wrote one
 * file at once would each take the other's text for its own. */
export function turnsOf(workspace: object): Turns {
  const its = turns.get(workspace) ?? new Turns();
  turns.set(workspace, its);
  return its;
}

/** How a file is now; undefined when there is none. */
export async function stampOf({ files, path }: Stored): Promise<Stamp | undefined> {
  const stats = await files.stats(path);
  if (stats?.kind !== "file") return undefined;
  return { stamp: `${stats.lastModified}-${stats.size}`, size: stats.size ?? 0 };
}
/** Whether it is as it was at `stamp`. */
export const isStill = async (content: Stored, stamp: string) =>
  (await stampOf(content))?.stamp === stamp;

/** Gives a file to its instance. */
async function readInto(
  instance: Instance,
  { files, path }: Stored,
  file: string,
  { stamp, size }: Stamp,
  far?: (done: number) => void,
): Promise<void> {
  await instance.begin();
  for (let at = 0; ; ) {
    let answer: { again?: true } | Problem;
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
      answer = await instance.more(file, bytes, at);
      at += length;
    } else {
      answer = await instance.end(stamp);
      if (!("again" in answer) && !("reason" in answer)) return;
    }
    if ("reason" in answer) return instance.wrong(stamp, answer);
    if (answer.again) at = 0;
  }
}

/** Gives a text to an instance that no file holds: an answer, for example. */
export const giveBytes = (instance: Instance, name: string, bytes: Uint8Array, stamp: string) => {
  async function* read(_: string, { start = 0, length = bytes.length } = {}) {
    yield bytes.subarray(start, start + length);
  }
  const content = { files: { read } as unknown as FilesApi, path: name };
  return readInto(instance, content, name, { stamp, size: bytes.length });
};

/** Writes what an instance has into its file, beside it first: nobody finds half a file. False when
 * somebody else wrote the file since `stamp`: that stays. `who` writes: each has a name of its own
 * for what is not whole yet. */
export async function writeFrom(
  instance: Instance,
  content: Stored,
  stamp: string,
  changed: () => void,
  who: string,
): Promise<boolean> {
  const { files, path } = content;
  const partial = path.replace(/[^/]*$/, (name) => `.${name}.${who}.part`);
  const encoder = new TextEncoder();
  let page = await instance.page();
  const { edits } = page;
  await files.write(
    partial,
    (async function* () {
      for (;;) {
        yield encoder.encode(page.text);
        if (page.next === undefined) return;
        page = await instance.page(page.next);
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
  if (its) await instance.filed(edits, its.stamp);
  return true;
}

/** Before an instance goes, as its file was given a name of another kind: what the file doesn't have
 * yet is written there. The file is read again first, as another fragment may have done the same with
 * it just now: what was changed here is put into what it says. */
export async function writeLast(
  instance: Instance & { toWrite(): Promise<number> },
  content: Stored,
  changed: () => void,
  who: string,
): Promise<void> {
  while (await instance.toWrite()) {
    const now = await stampOf(content);
    if (!now) return;
    await readInto(instance, content, content.path, now);
    // it can't be read any more, or has all of it
    if (!(await instance.toWrite())) return;
    if (await writeFrom(instance, content, now.stamp, changed, who)) return;
  }
}

/** Files that are given to their instances now, by the instances' keys. */
export class Readings {
  /** How far each is, in percent. */
  readonly #now = new Map<string, number>();
  readonly #failed = new Map<string, { reason: string; until: number; n: number }>();

  /** `name`: whose they are, for what is logged. */
  constructor(readonly name: string) {}

  /** How far the file is, when it is being read, or why its storage did not give it. */
  of(key: string): { done: number } | { reason: string } | undefined {
    const done = this.#now.get(key);
    if (done !== undefined) return { done };
    const failed = this.#failed.get(key);
    return failed && failed.until > Date.now() ? { reason: failed.reason } : undefined;
  }

  /** Gives the file to its instance. False when it is large: it is read while nobody waits, and
   * `told` is called when it is there, and when it is to be asked for again. */
  async take(
    key: string,
    instance: Instance,
    content: Stored,
    file: string,
    its: Stamp,
    told: (read: boolean) => unknown,
  ): Promise<boolean> {
    if (its.size <= WAITED) {
      await readInto(instance, content, file, its);
      await told(true);
      return true;
    }
    this.#now.set(key, 0);
    const reading = async () => {
      try {
        await readInto(instance, content, file, its, (done) => this.#now.set(key, done));
        this.#failed.delete(key);
      } catch (e) {
        console.error(`${this.name}: a file was not read:`, e);
        // the storage failed, not the file: it is tried again
        const n = (this.#failed.get(key)?.n ?? 0) + 1;
        const wait = Math.min(SELDOM, TOLD * 2 ** (n - 1));
        const reason = e instanceof Error ? e.message : String(e);
        this.#failed.set(key, { reason, until: Date.now() + wait, n });
        // a page that shows it says why, and asks again when it may
        setTimeout(() => told(false), wait + 10);
        this.#now.delete(key);
        return told(false);
      }
      this.#now.delete(key);
      return told(true);
    };
    void reading().catch(() => {});
    return false;
  }
}
