// How the chain (chain.ts) reads a place's files: several at once up to a maximum (`Reads`), the next
// one started as soon as one ends, apart from the batches in which what was read is written. So a
// file that takes long holds up none of the others, and one that never ends is given up. `Tries`
// remembers on the disk what was running: work that ended the host (its memory ran out, say) is
// found when the host is back, tried alone, and set aside when it ends the host again.

import type { FilesApi } from "@statewalker/webrun-files";
import { readText, writeBytes } from "./builder.js";

export const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Lets what waits for this thread go first. When it was busy for long, rests as long as it was (at
 * most `most` ms): the work takes about half of the thread, and the people using it the rest. */
export async function breathe(most = 500): Promise<void> {
  const at = Date.now();
  await sleep(0);
  const late = Date.now() - at;
  if (late > 20) await sleep(Math.min(late, most));
}

/** Waits for work that may last longer than a step of a job, at most `ms`: undefined, and it goes
 * on, its result kept in `held` for who asks next. A host may start a long step again while it
 * still runs (statewalker/statewalker-platform#1139). */
export async function upTo<T extends object>(
  held: { work?: Promise<T> },
  start: () => Promise<T>,
  ms: number,
): Promise<T | undefined> {
  const work = held.work ?? start();
  held.work = work;
  // one that fails with nobody waiting fails the next who asks
  work.catch(() => {});
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((done) => {
    timer = setTimeout(() => done(undefined), ms);
  });
  const taken = () => {
    if (held.work === work) held.work = undefined;
  };
  try {
    const result = await Promise.race([work, late]);
    if (result) taken();
    return result;
  } catch (e) {
    taken();
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// ---- what ended the host ---------------------------------------------------------------------

const TRIES = "/tries.json";

/** What is running, and how often each task was when the host ended; kept beside the engine's
 * state. A task is a builder's on a file (`taskOf`); `of` is the file as it was: changed, it is
 * another. */
export class Tries {
  #folder: FilesApi;
  /** The files being read, and the batch of tasks that runs beside them. */
  #running = { reads: [] as string[], batch: [] as string[] };
  #tries = new Map<string, { of: string; n: number }>();

  private constructor(folder: FilesApi) {
    this.#folder = folder;
  }

  /** `ended`: the host ended since these were written (else the workspace was replaced). `of` says
   * what a task still queued is of; undefined for one that is not. */
  static async open(
    folder: FilesApi,
    ended: boolean,
    of: (task: string) => Promise<string | undefined>,
  ): Promise<Tries> {
    const tries = new Tries(folder);
    const kept = JSON.parse((await readText(folder, TRIES)) ?? "{}") as {
      running?: string[];
      tries?: [string, { of: string; n: number }][];
    };
    tries.#tries = new Map(kept.tries);
    const running = ended ? (kept.running ?? []) : [];
    for (const task of running) {
      const now = await of(task);
      if (now !== undefined) tries.#tries.set(task, { of: now, n: tries.of(task, now) + 1 });
    }
    if (running.length) await tries.#write();
    return tries;
  }

  /** How often the host ended while this task ran. */
  of(task: string, of: string): number {
    const known = this.#tries.get(task);
    return known?.of === of ? known.n : 0;
  }

  /** These run now, and no others of their kind: written before they start. */
  async run(kind: "reads" | "batch", tasks: string[]): Promise<void> {
    this.#running[kind] = tasks;
    await this.#write();
  }

  /** These ended, and not the host with them. */
  async done(tasks: Iterable<string>): Promise<void> {
    this.#running.batch = [];
    let known = false;
    for (const task of tasks) known = this.#tries.delete(task) || known;
    if (known) await this.#write();
  }

  /** Nothing is left to run. */
  async idle(): Promise<void> {
    this.#running.batch = [];
    if (this.#running.reads.length) await this.run("reads", []);
  }

  /** Forgets those that `which` says. */
  async forget(which: (task: string) => boolean): Promise<void> {
    await this.done([...this.#tries.keys()].filter(which));
  }

  #write(): Promise<void> {
    const { reads, batch } = this.#running;
    const kept = { running: [...reads, ...batch], tries: [...this.#tries] };
    return writeBytes(this.#folder, TRIES, JSON.stringify(kept)).then(() => {});
  }
}

// ---- the files being read --------------------------------------------------------------------

/** A file to read: `of`, what the engine knows of it now; `first`, it was just changed; `tries`,
 * how often the host ended while it was read. */
export interface Wanted {
  path: string;
  of: string;
  first: boolean;
  tries: number;
}

/** What came of a file. */
export type Outcome<T> = { read: T; size: number } | { error: unknown };

interface Reading<T> {
  of: string;
  /** None: it is being read. */
  outcome?: Outcome<T>;
}

export interface ReadsOptions<T> {
  /** Reads a file; "busy" when it has to be asked for again. */
  read(path: string): Promise<{ read: T; size: number } | "busy">;
  /** Whether the storage of the files does not answer at all. */
  away(): Promise<boolean>;
  /** Called before files are read, with all those that may be from now on. */
  starting(paths: string[]): Promise<void>;
  /** At most so many are read at once (a file just changed may be one more), and at most so many,
   * or so many characters, wait to be written. */
  limits(): {
    parallel: number;
    waiting: number;
    size: number;
    /** When a busy one is asked for again, and for how long while none is read. */
    busyMs: number;
    busyFor: number;
    /** The longest a file is read. */
    fileMs: number;
    /** When a storage that went away is asked again. */
    awayMs: number;
    /** A file that ended the host so often is not read. */
    tries: number;
  };
}

/** How many files are written as being read together: one write for each would cost more than
 * reading a small file. */
const AHEAD = 16;

export class Reads<T> {
  #o: ReadsOptions<T>;
  #wanted: Wanted[] = [];
  #readings = new Map<string, Reading<T>>();
  #active = new Set<Reading<T>>();
  /** Those read alone, as they may end the host. */
  #alone = false;
  /** Written as being read. */
  #announced = new Set<string>();
  /** Those refused as busy, the last one last: they come after the others; since when none was
   * read. */
  #later = new Set<string>();
  #refused: number | undefined;
  #filling = false;
  #stopped = false;
  #listeners = new Set<() => void>();
  /** Since when the storage does not answer. */
  awaySince: number | undefined;
  /** Until when none is read, as the storage did not answer. Nothing wakes at that time: who still
   * wants files says so again (`want`), and nobody does after the host or the work has ended. */
  #restsUntil = 0;

  constructor(options: ReadsOptions<T>) {
    this.#o = options;
  }

  /** The files to read, in their order, from now on. */
  want(files: Wanted[]): void {
    // one read as it was before is read again, and nobody takes one that is gone; what is being read
    // still has its place
    const now = new Map(files.map(({ path, of }) => [path, of]));
    for (const [path, { of }] of this.#readings)
      if (now.get(path) !== of) this.#readings.delete(path);
    for (const path of this.#later) if (!now.has(path)) this.#later.delete(path);
    // what may end the host comes after all the others
    this.#wanted = [...files.filter((f) => !f.tries), ...files.filter((f) => f.tries)];
    void this.#fill();
  }

  /** What came of a file, if it was read as it is now. */
  take(path: string, of: string): Outcome<T> | undefined {
    const reading = this.#readings.get(path);
    if (reading?.of !== of || !reading.outcome) return undefined;
    this.#readings.delete(path);
    this.#wanted = this.#wanted.filter((f) => f.path !== path);
    return reading.outcome;
  }

  ended = (path: string) => !!this.#readings.get(path)?.outcome;

  /** Whether a file is being read, and whether it is one that may end the host. */
  get busy(): boolean {
    return this.#active.size > 0;
  }
  /** Whether a storage that did not answer is being asked again. */
  get asking(): boolean {
    return this.#filling || this.#active.size > 0;
  }
  get alone(): boolean {
    return this.#alone;
  }

  /** Whether some were read, and not taken yet. */
  get #waiting(): boolean {
    return [...this.#readings.values()].some(({ outcome }) => outcome);
  }

  /** Whether some files are not being read yet, that could be before others are taken. */
  get left(): boolean {
    const waiting = this.#waiting;
    return this.#wanted.some(({ path, tries }) => !this.#readings.has(path) && !(tries && waiting));
  }

  /** Whether no more are read before some are taken. */
  get full(): boolean {
    const { waiting, size } = this.#o.limits();
    let n = 0;
    let all = 0;
    for (const { outcome } of this.#readings.values())
      if (outcome) {
        n++;
        if ("size" in outcome) all += outcome.size;
      }
    return n >= waiting || all >= size;
  }

  /** What was read is forgotten: of these files, or of all. */
  forget(which: (path: string) => boolean = () => true): void {
    for (const path of [...this.#readings.keys()]) if (which(path)) this.#readings.delete(path);
  }

  stop(): void {
    this.#stopped = true;
    this.#wanted = [];
    this.wake();
  }

  wake(): void {
    for (const listener of [...this.#listeners]) listener();
  }

  /** Waits for one to end, or for `wake`, at most `ms`. */
  async next(ms: number): Promise<void> {
    await new Promise<void>((done) => {
      const end = () => {
        clearTimeout(timer);
        this.#listeners.delete(end);
        done();
      };
      const timer = setTimeout(end, Math.max(0, ms));
      this.#listeners.add(end);
    });
  }

  /** The files not read yet, in the order they are. */
  *#next(): Generator<Wanted> {
    const left = this.#wanted.filter(({ path }) => !this.#readings.has(path));
    if (!this.#later.size) return yield* left;
    const refused = new Map<string, Wanted>();
    for (const file of left)
      if (!this.#later.has(file.path)) yield file;
      else refused.set(file.path, file);
    for (const path of this.#later) {
      const file = refused.get(path);
      if (file) yield file;
    }
  }

  /** The next file to read, if there is room for it. */
  #pick(): Wanted | undefined {
    if (this.#stopped || this.#alone || this.full) return undefined;
    const { parallel } = this.#o.limits();
    if (Date.now() < this.#restsUntil) return undefined;
    // one is enough to see that a storage is back
    if (this.awaySince !== undefined && this.#active.size) return undefined;
    for (const file of this.#next()) {
      // what was read is written before the host may end
      if (file.tries && this.#waiting) return undefined;
      const room = file.tries ? 1 : parallel + (file.first ? 1 : 0);
      if (this.#active.size < room) return file;
    }
    return undefined;
  }

  async #fill(): Promise<void> {
    if (this.#filling) return;
    this.#filling = true;
    try {
      for (let file = this.#pick(); file; file = this.#pick()) {
        const { path, of, tries } = file;
        if (tries >= this.#o.limits().tries) {
          const error = new Error(
            `Reading it ended the server ${tries} times: it is left out until it changes`,
          );
          this.#readings.set(path, { of, outcome: { error } });
          this.wake();
          continue;
        }
        if (tries || !this.#announced.has(path)) await this.#announce(file);
        await breathe();
        // what was wanted may have changed meanwhile
        if (this.#pick() !== file) continue;
        this.#start(file);
      }
    } catch (e) {
      // nothing is read that was not written as being read
      console.error("The files being read were not written down:", e);
      this.#restsUntil = Date.now() + 1000;
    } finally {
      this.#filling = false;
    }
  }

  async #announce(file: Wanted): Promise<void> {
    const paths = [file.path];
    if (!file.tries) {
      for (const [path, { outcome }] of this.#readings) if (!outcome) paths.push(path);
      for (const { path, tries } of this.#next()) {
        if (paths.length >= AHEAD) break;
        if (!tries && path !== file.path) paths.push(path);
      }
    }
    await this.#o.starting(paths);
    this.#announced = new Set(paths);
  }

  #start({ path, of, tries }: Wanted): void {
    const reading: Reading<T> = { of };
    this.#readings.set(path, reading);
    this.#active.add(reading);
    if (tries) this.#alone = true;
    void this.#read(path, reading).finally(() => {
      this.#active.delete(reading);
      if (tries) this.#alone = false;
      this.wake();
      void this.#fill();
    });
  }

  async #read(path: string, reading: Reading<T>): Promise<void> {
    const { fileMs, busyMs, busyFor, awayMs } = this.#o.limits();
    /** It is read again later. */
    const putBack = () => {
      if (this.#readings.get(path) === reading) this.#readings.delete(path);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const late = new Promise<never>((_, reject) => {
        const error = new Error(`It was not read in ${Math.round(fileMs / 1000)} seconds`);
        timer = setTimeout(() => reject(error), fileMs);
      });
      const found = await Promise.race([this.#o.read(path), late]);
      this.awaySince = undefined;
      if (found !== "busy") {
        this.#refused = undefined;
        this.#later.delete(path);
        reading.outcome = found;
        return;
      }
      this.#refused ??= Date.now();
      if (Date.now() - this.#refused < busyFor) {
        putBack();
        this.#later.delete(path);
        this.#later.add(path);
        // its place stays taken: the next one would be refused as well
        await sleep(busyMs);
        return;
      }
      // the next ones have their time too; no fact about the file, so not kept as one: what failed
      // runs again in the next wake
      this.#refused = undefined;
      reading.outcome = { error: new Error("It was not read: too many files are being read") };
    } catch (error) {
      if (await this.#o.away()) {
        // no fault of the file's
        putBack();
        this.awaySince ??= Date.now();
        this.#restsUntil = Date.now() + awayMs;
        return;
      }
      this.awaySince = undefined;
      this.#refused = undefined;
      reading.outcome = { error };
    } finally {
      clearTimeout(timer);
    }
  }
}
