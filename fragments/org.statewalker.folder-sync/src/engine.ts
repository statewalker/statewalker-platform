// Two folders kept the same, each any FilesApi, over a third one that keeps what the
// synchronization knows (statewalker/statewalker-platform#788). No platform code: it runs
// wherever a FilesApi does.
//
// It is built as the builders' projects are, on webrun-builder: a source collection per side (a
// row per file: its size and time), one task per path that has a row on either side, a durable
// queue. Only the paths whose rows changed are looked at, and a run cut short goes on where it
// stopped. Beside the engine's state, a record per path (`Known`) keeps what both sides were when
// they were last the same: it tells a new file from one deleted on the other side, and a file
// changed on one side from one changed on both.
//
// What happens to a path, by what changed since its record:
//   on one side                      copied to the other
//   deleted on one, same on the other   deleted there, or held for a person when many go at once
//   deleted on one, changed on the other   the changed file comes back
//   on both, the same content        recorded, nothing copied
//   on both, different contents      a conflict: both stay as they are until a person picks one

import {
  BuildEngine,
  FilesKV,
  type Json,
  type KV,
  type KvWrite,
  MemKV,
  makeProjectIgnore,
  type TaskContext,
} from "@statewalker/webrun-builder";
import { type FileStats, type FilesApi, tryReadText } from "@statewalker/webrun-files";

export type Side = "a" | "b";
export const SIDES: readonly Side[] = ["a", "b"];
export const otherSide = (side: Side): Side => (side === "a" ? "b" : "a");

/** Why a path is not the same on both sides, when the synchronization leaves it to a person. */
export type Pending =
  /** Changed on both sides, to different contents. */
  | { state: "conflict" }
  /** A file on one side, a folder on the other. */
  | { state: "kinds" }
  /** Deleted on `side` with many others: deleted on the other side once a person says so. */
  | { state: "held"; side: Side };
export type PendingFile = Pending & { path: string };

/** What a step did, and how many paths are left. */
export interface Stepped {
  /** The paths it looked at. */
  done: number;
  left: number;
}

/** A path that could not be synchronized (its storage refused it), tried again on a full look. */
export interface Failed {
  path: string;
  error: string;
}

export interface SyncOptions {
  a: FilesApi;
  b: FilesApi;
  /** Where it keeps what it knows, of this pair alone. */
  state: FilesApi;
  /** A path that is not synchronized: neither copied nor deleted. Files and folders whose name
   * starts with a dot, `node_modules` and what either side's `.projectignore` matches never are. */
  ignore?: (path: string) => boolean;
  /** Hears each file it wrote or removed, as soon as it did. */
  onWrite?: (side: Side, path: string) => void;
}

interface Stamp {
  size: number;
  mtime: number;
  /** Its content's, when its size and time do not tell it from the version before. */
  hash?: string;
}
interface Known {
  /** Both sides as they were when they were the same. */
  a?: Stamp;
  b?: Stamp;
  /** That content's hash. */
  hash?: string;
  /** A copy under way: recorded before the first byte is written, so what a stopped host left
   * half written is known as such. */
  writing?: { to: Side; from: Stamp };
  /** A person's choice for a conflict: this side's version. */
  keep?: Side;
  /** A person's yes to its deletion on the other side. */
  drop?: true;
}

const TASK = "sync";
const PENDING = "pending";
const KNOWN = "known/";
/** The paths looked at together, and in one step. */
const TOGETHER = 4;
const STEP = 16;
/** How often a file is read again when it changes while it is copied. */
const TRIES = 3;
/** A loss this large waits for a person: at least so many files, and half of those known. */
const MANY = 5;
/** So does the loss of all the files, at least so many, of a folder that is still there. */
const SEVERAL = 2;

/** Two times of one file. A store may give the full time when it lists and whole seconds when it
 * is asked about one file (S3's). */
const sameTime = (x: number, y: number) =>
  x === y || ((x % 1000 === 0 || y % 1000 === 0) && Math.floor(x / 1000) === Math.floor(y / 1000));
const sameStamp = (x: Stamp | undefined, y: Stamp | undefined) =>
  x === y || (!!x && !!y && x.size === y.size && sameTime(x.mtime, y.mtime));

const stampOf = (stats: FileStats | undefined): Stamp | undefined =>
  stats?.kind === "file" ? { size: stats.size, mtime: stats.lastModified } : undefined;

const at = (path: string) => `/${path}`;
/** The folders a path is in, the outermost first. */
const above = (path: string) =>
  path
    .split("/")
    .slice(0, -1)
    .map((_, i, names) => names.slice(0, i + 1).join("/"));

/** Whether a path is one no folder is synchronized with: a file or a folder whose name starts with
 * a dot, or `node_modules`, or anything in one. */
export const isLeft = (path: string) =>
  path.split("/").some((name) => name.startsWith(".") || name === "node_modules");

/** A stream's hash that does not depend on how it is cut in chunks: SHA-256 of the SHA-256s of
 * its blocks (WebCrypto digests no stream). */
function hasher() {
  const BLOCK = 1 << 20;
  const block = new Uint8Array(BLOCK);
  const digests: Uint8Array[] = [];
  let filled = 0;
  const close = async () => {
    digests.push(new Uint8Array(await crypto.subtle.digest("SHA-256", block.subarray(0, filled))));
    filled = 0;
  };
  return {
    size: 0,
    async add(chunk: Uint8Array) {
      this.size += chunk.length;
      for (let from = 0; from < chunk.length; ) {
        const part = chunk.subarray(from, from + BLOCK - filled);
        block.set(part, filled);
        filled += part.length;
        from += part.length;
        if (filled === BLOCK) await close();
      }
    },
    async end(): Promise<string> {
      await close();
      const all = new Uint8Array(digests.length * 32);
      digests.forEach((d, i) => {
        all.set(d, i * 32);
      });
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", all));
      return Array.from(digest, (x) => x.toString(16).padStart(2, "0")).join("");
    },
  };
}

/** Some storages end the read of a file that they cannot read, as if it were shorter. */
const NOT_WHOLE = "It could not be read whole";
async function hashOf(files: FilesApi, path: string, size: number): Promise<string> {
  const h = hasher();
  for await (const chunk of files.read(at(path))) await h.add(chunk);
  if (h.size !== size) throw new Error(NOT_WHOLE);
  return h.end();
}

/** Whether `part`, of `size` bytes, holds the beginning of `whole`, or all of it. */
async function isBeginning(
  part: AsyncIterable<Uint8Array>,
  size: number,
  whole: AsyncIterable<Uint8Array>,
) {
  const rest = whole[Symbol.asyncIterator]();
  let have: Uint8Array = new Uint8Array();
  let read = 0;
  try {
    for await (let chunk of part) {
      read += chunk.length;
      while (chunk.length) {
        if (!have.length) {
          const next = await rest.next();
          if (next.done) return false;
          have = next.value;
          continue;
        }
        const n = Math.min(have.length, chunk.length);
        for (let i = 0; i < n; i++) if (have[i] !== chunk[i]) return false;
        have = have.subarray(n);
        chunk = chunk.subarray(n);
      }
    }
    return read === size;
  } finally {
    await rest.return?.();
  }
}

/** A KV in memory whose writes go to `kept`: at once, or together after `together` (a look at
 * thousands of files is then one write, and lost as a whole if the host stops: it is looked at
 * again). */
class Store implements KV {
  #mem = new MemKV();
  #waiting: Map<string, KvWrite> | undefined;
  #kept: KV;
  private constructor(kept: KV) {
    this.#kept = kept;
  }
  static async open(files: FilesApi): Promise<Store> {
    const kept = await FilesKV.open(files, "/state");
    const store = new Store(kept);
    const rows: KvWrite[] = [];
    for await (const [key, value] of kept.scan("")) rows.push({ key, value });
    await store.#mem.commit(rows);
    return store;
  }
  get(key: string) {
    return this.#mem.get(key);
  }
  scan(prefix: string, options?: { after?: string; limit?: number }) {
    return this.#mem.scan(prefix, options);
  }
  async commit(writes: readonly KvWrite[]): Promise<boolean[]> {
    const applied = await this.#mem.commit(writes);
    // (its conditions were checked above, against the same values)
    const made = writes
      .filter((_, i) => applied[i])
      .map(({ key, value }) => (value === undefined ? { key } : { key, value }));
    if (this.#waiting) for (const w of made) this.#waiting.set(w.key, w);
    else if (made.length) await this.#kept.commit(made);
    return applied;
  }
  async together<T>(work: () => Promise<T>): Promise<T> {
    if (this.#waiting) return work();
    this.#waiting = new Map();
    try {
      return await work();
    } finally {
      const writes = [...this.#waiting.values()];
      this.#waiting = undefined;
      if (writes.length) await this.#kept.commit(writes);
    }
  }
}

/** Opens a pair's synchronization over the state it kept. One at a time per state. */
export async function openSync(options: SyncOptions): Promise<FolderSync> {
  const sync = new FolderSync(options, await Store.open(options.state));
  await sync.start();
  return sync;
}

type Rows = Record<Side, Stamp | undefined>;

export class FolderSync {
  #files: Record<Side, FilesApi>;
  #store: Store;
  #engine: BuildEngine;
  #options: SyncOptions;
  /** Read from the sides' files, before the first look, touch or step. */
  #ignored: ((path: string) => boolean) | undefined;
  /** What the last look found that `ignore` leaves out. */
  readonly leftOut = new Set<string>();
  /** The sides that lost many files at once. */
  #lost = new Set<Side>();
  /** Their folders that cannot be read, and those that are there and list nothing, where several
   * files were: a disk's does while another one, mounted in it, is away. */
  #emptied: Record<Side, Set<string>> = { a: new Set(), b: new Set() };
  /** The paths it changed in this run: the rows their tasks read, and what they are now. */
  #changed = new Map<string, { read: Rows; now: Rows }>();
  /** One look, choice or step at a time. */
  #turn: Promise<unknown> = Promise.resolve();

  constructor(options: SyncOptions, store: Store) {
    this.#options = options;
    this.#files = { a: options.a, b: options.b };
    this.#store = store;
    this.#engine = new BuildEngine({
      store,
      batchSize: STEP,
      concurrency: TOGETHER,
      builders: [
        {
          id: TASK,
          inputs: SIDES,
          outputs: [PENDING],
          run: (ctx) => this.#task(ctx),
          // gone on both sides
          dispose: (path) => this.#know(path, undefined),
        },
      ],
    });
  }

  async start(): Promise<void> {
    await this.#weigh();
  }

  /** How many paths wait for `step`: some from before, when a host stopped under a run. */
  left(): Promise<number> {
    return this.#inTurn(() => this.#left());
  }

  #inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = this.#turn.then(work, work);
    this.#turn = next.catch(() => {});
    return next;
  }

  // ---- what there is ----

  /** Looks at every file of both sides, and tries again those that failed. Answers how many
   * paths wait for `step`. */
  look(): Promise<number> {
    return this.#inTurn(async () => {
      await this.#rules();
      this.leftOut.clear();
      // both read before anything is recorded: a storage that fails tells nothing
      const [a, b] = await Promise.all([this.#list("a"), this.#list("b")]);
      await this.#store.together(async () => {
        for (const [side, found] of [["a", a] as const, ["b", b] as const]) {
          for (const path of await this.#engine.keys(side))
            if (!found.has(path)) await this.#engine.remove(side, path);
          for (const [path, stamp] of found) await this.#put(side, path, stamp);
        }
        for (const { key } of await this.#engine.deadLetters())
          await this.#engine.requeue(TASK, key);
      });
      await this.#weigh();
      return this.#left();
    });
  }

  /** Looks at `paths` of a side, told changed: a folder's with everything in it; "": all. */
  touch(side: Side, paths: Iterable<string>): Promise<number> {
    return this.#inTurn(async () => {
      if (!this.#ignored) await this.#rules();
      await this.#store.together(async () => {
        for (const path of new Set(paths)) await this.#touch(side, path);
      });
      await this.#weigh();
      return this.#left();
    });
  }

  async #touch(side: Side, path: string) {
    if (path && this.#ignored?.(path)) return;
    const stats = path ? await this.#files[side].stats(at(path)) : undefined;
    const stamp = stampOf(stats);
    if (stamp) {
      const row = await this.#row(side, path);
      // told changed, and nothing shows it: its content says
      if (row && sameStamp(row, stamp))
        stamp.hash = await hashOf(this.#files[side], path, stamp.size).catch(() => "unread");
      const { hash } = (await this.#known(path)) ?? {};
      if (!stamp.hash || stamp.hash !== (row?.hash ?? hash)) await this.#put(side, path, stamp);
      return;
    }
    const found = await this.#list(side, path);
    const under = path && `${path}/`;
    for (const key of await this.#engine.keys(side))
      if ((key === path || key.startsWith(under)) && !found.has(key))
        await this.#engine.remove(side, key);
    for (const [key, stamp] of found) await this.#put(side, key, stamp);
  }

  async #list(side: Side, folder = ""): Promise<Map<string, Stamp>> {
    const found = new Map<string, Stamp>();
    for await (const info of this.#files[side].list(at(folder), { recursive: true })) {
      const path = info.path.replace(/^\/+/, "");
      const stamp = stampOf(info);
      if (stamp && !this.#ignored?.(path)) found.set(path, stamp);
    }
    return found;
  }

  /** A side's row for a file. One whose size and time are the same keeps what is known more. */
  async #put(side: Side, path: string, stamp: Stamp) {
    if (!stamp.hash && sameStamp(await this.#row(side, path), stamp)) return;
    await this.#engine.put(side, path, stamp as unknown as Json);
  }

  async #row(side: Side, path: string) {
    return (await this.#engine.get(side, path)) as unknown as Stamp | undefined;
  }

  async #rules() {
    const rules = await Promise.all(
      SIDES.map(async (side) =>
        makeProjectIgnore(await tryReadText(this.#files[side], "/.projectignore")),
      ),
    );
    this.#ignored = (path) =>
      isLeft(path) || rules.some((ignored) => ignored(path)) || this.#leaves(path);
  }

  #leaves(path: string): boolean {
    if (!this.#options.ignore?.(path)) return false;
    this.leftOut.add(path);
    return true;
  }

  /** Finds the sides that lost many files at once: a storage that came back empty, a disk that is
   * not there, or a person who did delete them. */
  async #weigh() {
    const gone = { a: 0, b: 0 };
    const under = { a: new Map<string, number>(), b: new Map<string, number>() };
    let known = 0;
    const [a, b] = await Promise.all(
      SIDES.map(async (side) => new Set(await this.#engine.keys(side))),
    );
    for await (const [key, json] of this.#store.scan(KNOWN)) {
      const { a: had, drop } = JSON.parse(json) as Known;
      if (!had || drop) continue;
      known++;
      const path = key.slice(KNOWN.length);
      if (a?.has(path) === b?.has(path)) continue;
      const side = a?.has(path) ? "b" : "a";
      gone[side]++;
      for (const folder of above(path)) under[side].set(folder, (under[side].get(folder) ?? 0) + 1);
    }
    for (const [side, there] of [["a", a] as const, ["b", b] as const]) {
      const left = new Set([...(there ?? [])].flatMap(above));
      this.#emptied[side] = new Set();
      for (const [folder, n] of under[side]) {
        if (left.has(folder)) continue;
        const is = await this.#folder(side, folder);
        if (is === "unreadable" || (is === "empty" && n >= SEVERAL))
          this.#emptied[side].add(folder);
      }
    }
    this.#lost = new Set(
      SIDES.filter(
        (s) => gone[s] && (gone[s] === known || (gone[s] >= MANY && gone[s] * 2 >= known)),
      ),
    );
  }

  /** What a folder where files were is now. */
  async #folder(side: Side, folder: string): Promise<"empty" | "unreadable" | undefined> {
    const files = this.#files[side];
    try {
      // (with all that is under it: a disk that cannot read it says so, instead of nothing)
      for await (const _ of files.list(at(folder), { recursive: true })) return undefined;
      return (await files.stats(at(folder)))?.kind === "directory" ? "empty" : undefined;
    } catch {
      return "unreadable"; // nothing says that its files are gone
    }
  }

  // ---- a run ----

  async #left(): Promise<number> {
    return (await this.#engine.status()).queued[TASK] ?? 0;
  }

  /** Synchronizes the next paths. Done when none is left. */
  step(): Promise<Stepped> {
    return this.#inTurn(async () => {
      if (!this.#ignored) await this.#rules();
      const before = await this.#left();
      await this.#engine.run({ maxTasks: STEP });
      const left = await this.#left();
      if (!left) await this.#settle();
      return { done: Math.max(0, before - left), left };
    });
  }

  /** What it wrote is what its rows say from now on (a row changed meanwhile stays): looked at
   * from the records alone. */
  async #settle() {
    const changed = [...this.#changed];
    this.#changed.clear();
    if (!changed.length) return;
    await this.#store.together(async () => {
      for (const [path, { read, now }] of changed)
        for (const side of SIDES) {
          const row = await this.#row(side, path);
          if (JSON.stringify(row) !== JSON.stringify(read[side])) continue;
          const stamp = now[side];
          if (stamp) await this.#put(side, path, stamp);
          else if (row) await this.#engine.remove(side, path);
        }
      await this.#engine.run();
    });
  }

  /** The files left to a person. */
  async pending(): Promise<PendingFile[]> {
    return (await this.#engine.list(PENDING)).map(
      ({ key, value }) => ({ path: key, ...(value as unknown as Pending) }) as PendingFile,
    );
  }

  async failed(): Promise<Failed[]> {
    return (await this.#engine.deadLetters()).map(({ key, error }) => ({
      path: key,
      error: error.replace(/^Error: /, ""),
    }));
  }

  /** How many files are the same on both sides. */
  async count(): Promise<number> {
    let n = 0;
    for await (const [, json] of this.#store.scan(KNOWN)) if ((JSON.parse(json) as Known).a) n++;
    return n;
  }

  // ---- a person's choices, done by the next steps ----

  /** A conflict's file: `keep`'s version on both sides. */
  keep(path: string, keep: Side): Promise<void> {
    return this.#inTurn(async () => {
      await this.#know(path, { ...(await this.#known(path)), keep });
      await this.#engine.requeue(TASK, path);
    });
  }

  /** The deletions held: made on the other side too, or the files brought back. */
  settleHeld(choice: "delete" | "restore"): Promise<number> {
    return this.#inTurn(async () => {
      const held = (await this.pending()).filter(({ state }) => state === "held");
      await this.#store.together(async () => {
        for (const { path } of held) {
          const known = await this.#known(path);
          await this.#know(path, choice === "delete" ? { ...known, drop: true } : undefined);
          await this.#engine.requeue(TASK, path);
        }
      });
      await this.#weigh();
      return held.length;
    });
  }

  // ---- one path ----

  async #known(path: string): Promise<Known | undefined> {
    const json = await this.#store.get(KNOWN + path);
    return json === undefined ? undefined : (JSON.parse(json) as Known);
  }
  async #know(path: string, known: Known | undefined): Promise<void> {
    await this.#store.commit([
      known ? { key: KNOWN + path, value: JSON.stringify(known) } : { key: KNOWN + path },
    ]);
  }

  async #task(ctx: TaskContext) {
    const path = ctx.key;
    if (this.#ignored?.(path)) return;
    const [a, b] = (await Promise.all(SIDES.map((side) => ctx.get(side, path)))) as unknown as [
      Stamp | undefined,
      Stamp | undefined,
    ];
    const pending = await this.#reconcile(path, { a, b });
    if (pending) ctx.emit(PENDING, path, pending as unknown as Json);
  }

  async #reconcile(path: string, rows: Rows): Promise<Pending | undefined> {
    let known = await this.#known(path);
    const told = (side: Side) => !!rows[side]?.hash && rows[side]?.hash !== known?.hash;
    if (
      known?.a &&
      !known.writing &&
      !known.keep &&
      SIDES.every((side) => sameStamp(rows[side], known?.[side]) && !told(side))
    )
      return;

    const [statsA, statsB] = await Promise.all(SIDES.map((s) => this.#files[s].stats(at(path))));
    const stats = { a: statsA, b: statsB };
    const now: Rows = { a: stampOf(statsA), b: stampOf(statsB) };
    const same = async (hash: string | undefined): Promise<undefined> => {
      await this.#know(path, { a: now.a, b: now.b, ...(hash ? { hash } : {}) });
      this.#changed.set(path, { read: rows, now });
      return undefined;
    };
    const copy = async (from: Side): Promise<Pending | undefined> => {
      if (stats[otherSide(from)]?.kind === "directory") return { state: "kinds" };
      // (some storages take both, which others then cannot hold)
      if (!now[otherSide(from)])
        for (const folder of above(path))
          if (stampOf(await this.#files[otherSide(from)].stats(at(folder))))
            throw new Error(`"${folder}" is a file on the other side`);
      await this.#copy(path, from, now, known, rows);
      return;
    };
    if (!now.a && !now.b) {
      await this.#know(path, undefined);
      return;
    }
    if (known?.writing) {
      const { to, from: source } = known.writing;
      const from = otherSide(to);
      const files = this.#files;
      if (
        now[from] &&
        now[to] &&
        sameStamp(now[from], source) &&
        !sameStamp(now[to], known[to]) &&
        (await isBeginning(files[to].read(at(path)), now[to].size, files[from].read(at(path))))
      )
        return copy(from); // what a stopped host left of its own copy
      const { writing: _, ...rest } = known;
      known = rest;
    }
    if (known?.keep && now.a && now.b) return copy(known.keep);

    const changed = { a: false, b: false };
    for (const side of SIDES) {
      const [was, is] = [known?.[side], now[side]];
      changed[side] = !sameStamp(was, is) || told(side);
      // written again with the same content
      if (changed[side] && was && is && was.size === is.size)
        changed[side] = (await hashOf(this.#files[side], path, is.size)) !== known?.hash;
    }
    if (!changed.a && !changed.b) return same(known?.hash);
    if (changed.a && changed.b && now.a && now.b) {
      if (now.a.size === now.b.size) {
        const { size } = now.a;
        const [a, b] = await Promise.all(
          SIDES.map((side) => hashOf(this.#files[side], path, size)),
        );
        if (a === b) return same(a);
      }
      return { state: "conflict" };
    }
    // changed on one side, or deleted on one and changed on the other: the file there is
    const from: Side = changed.a && (now.a || !changed.b) ? "a" : "b";
    if (now[from]) return copy(from);
    const to = otherSide(from);
    // gone since it was looked at, with its storage maybe: a look says so first
    if (rows[from]) throw new Error("It was just deleted");
    const lost = this.#lost.has(from) || above(path).some((x) => this.#emptied[from].has(x));
    if (lost && !known?.drop) return { state: "held", side: from };
    await this.#remove(path, to);
    this.#changed.set(path, { read: rows, now: { a: undefined, b: undefined } });
    return;
  }

  /** Copies a file over the other side's, which is still as `now` says. A storage replaces a file
   * once the last byte came, so what is found wrong before that leaves the other side's as it was. */
  async #copy(path: string, from: Side, now: Rows, known: Known | undefined, read: Rows) {
    const to = otherSide(from);
    const { keep: _, drop: __, writing: ___, ...record } = known ?? {};
    const target = async () => stampOf(await this.#files[to].stats(at(path)));
    let before = now[to];
    // (a new file may be there, empty, as soon as its first byte comes)
    const untouched = (is: Stamp | undefined) =>
      sameStamp(is, before) || (!before && is?.size === 0);
    const check = async () => {
      if (untouched(await target())) return;
      // what is there is a person's, not the beginning of this copy
      await this.#know(path, record);
      throw new Error("It changed on both sides while it was copied");
    };
    for (let i = 0; i < TRIES; i++) {
      const source = stampOf(await this.#files[from].stats(at(path)));
      if (!source) throw new Error("It was deleted while it was copied");
      await check();
      await this.#know(path, { ...record, writing: { to, from: source } });
      const hash = hasher();
      const bytes = this.#files[from].read(at(path));
      let short = false;
      try {
        await this.#files[to].write(
          at(path),
          (async function* () {
            for await (const chunk of bytes) {
              await hash.add(chunk);
              yield chunk;
            }
            short = hash.size !== source.size;
            if (short) throw new Error(NOT_WHOLE);
            await check();
          })(),
        );
      } catch (e) {
        // edited while it was read: once more; not read at all: the last try says so
        if (short && i < TRIES - 1) continue;
        if (short && before === now[to]) await this.#know(path, record); // it wrote nothing
        throw e;
      }
      const written = await target();
      before = written;
      const after = stampOf(await this.#files[from].stats(at(path)));
      if (!sameStamp(after, source)) continue;
      if (written?.size !== source.size) throw new Error("The copy is not whole");
      const both = from === "a" ? { a: source, b: written } : { a: written, b: source };
      await this.#know(path, { ...both, hash: await hash.end() });
      this.#changed.set(path, { read, now: both });
      this.#options.onWrite?.(to, path);
      return;
    }
    throw new Error("It keeps changing while it is copied");
  }

  /** Removes a side's file, and the folders this leaves empty that the other side has not. */
  async #remove(path: string, side: Side) {
    const [files, other] = [this.#files[side], this.#files[otherSide(side)]];
    await files.remove(at(path));
    if (await files.stats(at(path))) throw new Error("It could not be deleted");
    await this.#know(path, undefined);
    this.#options.onWrite?.(side, path);
    for (let cut = path.lastIndexOf("/"); cut > 0; cut = path.lastIndexOf("/", cut - 1)) {
      const folder = at(path.slice(0, cut));
      if ((await other.stats(folder))?.kind === "directory") return;
      for await (const _ of files.list(folder)) return;
      await files.remove(folder);
    }
  }
}
