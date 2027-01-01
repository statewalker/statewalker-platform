// The chain: what is derived from every project's files, step by step (`Step`, api.ts). One
// webrun-builder engine per place (a project, or a mount's files outside its projects), over the
// steps of every fragment; its own two read a file through its `MarkdownAdapter` and cut it into
// pieces. All of it is the runtime's own work, kept in this fragment's instance; what a caller
// reads of it is filtered by their access (`productsOf`).
//
// A place is brought up to date when someone first asks for its products, by a scan (a file whose
// size and time are the same is not read again), and again once its last scan is older than
// `RESCAN_MS`; in between it follows the change stream. The work runs in the runtime, a batch at a
// time; what is left after `BUDGET_MS` is a job's (the Workflow "build"), so that it survives the
// runtime's sleep. Whoever works on a place takes its turn (`exclusive`).

import {
  Access,
  adapterToken,
  type JobInfo,
  Jobs,
  type Mount,
  Projects,
  plainUri,
  uriPath,
  type Workspace,
} from "@statewalker/core.sdk";
import { MarkdownAdapter, ProjectChanges, ProjectFiles } from "@statewalker/system.files/api";
import { isCode, neverText, unreadableReason } from "@statewalker/system.files/content";
import { L10n } from "@statewalker/system.l10n/api";
import {
  type BuildEngine,
  type BuilderDef,
  createBuildEngine,
  FilesKV,
  type Json,
  type KV,
  type KvWrite,
  MemKV,
} from "@statewalker/webrun-builder";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import {
  type Again,
  BuildJobs,
  CONTENT,
  type ContentRow,
  type DocumentPiece,
  EXTRACT,
  ID,
  PIECES,
  type PiecesRow,
  type ProductsApi,
  type ProductsState,
  SOURCES,
  SPLIT,
  Step,
  type StepFailure,
  type StepSpec,
  type StepTarget,
  type StoredSection,
} from "./api.js";
import { hashOf, readText, writeBytes } from "./builder.js";
import { piecesOf } from "./pieces.js";
import { NOTICES } from "./texts.js";
import type { TaskDone } from "./workflow.js";

/** The builder a chain's job names in its parameters. */
export const CHAIN = `${ID}/chain`;
/** The storage of the chain's products, as the runtime (the fragment's own adapter). */
export const ChainStorage = adapterToken<ChainStore>(`${ID}/chain-storage`);
export interface ChainStore {
  files: FilesApi;
  /** Writes texts by path in one call (null: removed). */
  put(texts: [path: string, text: string | null][]): Promise<unknown>;
}

/** A place used after its last scan is this old (ms) is scanned again: what changed outside the
 * runtime with no watcher reporting it. The most files a place holds (those that never have text,
 * as pictures, don't count), how long the runtime works
 * before a job goes on, and how long one step of that job does. How often a file refused as busy is
 * asked for again, and for how long while no other file of the place is read either. How long a
 * batch of files is read before it is written, and one of the files changed last, which go before
 * the others (a test changes them). */
export const LIMITS = {
  rescanMs: 60_000,
  files: 5000,
  budgetMs: 3000,
  stepMs: 2000,
  busyMs: 200,
  busyFor: 120_000,
  batchMs: 10_000,
  firstMs: 1000,
};
/** Tasks committed together. */
const BATCH = 32;
/** How many of the files changed last go before the others: more of them are a copy or a checkout,
 * whose files wait for each other as those of a first scan do. */
const FIRST = 32;
/** How many names a scan looks at, for each file a place may hold. */
const WALKED = 10;
const REPLACED = "The workspace is replaced";
/** Files whose rows are written together while a place is scanned. */
const SCAN_BATCH = 500;

const trim = (uri: string) => uri.replace(/\/+$/, "");
const under = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`);
/** No source: a dot file, or in a dot folder or a folder of packages: npm's, or the copies that a
 * site of notebooks holds (reading its hundred files made its first build take twice as long). */
const skipped = (name: string) =>
  name.startsWith(".") || name === "node_modules" || name === "_npm";
/** The engine keeps these for its own keys: a file named with one is left out. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: a file's name may hold them
const RESERVED = /[\u0000-\u0002]/;

/** A folder whose files the chain works on. */
interface Place {
  /** Its address with its names as they are (`plainUri`), as its files' paths are: no address. */
  uri: string;
  name: string;
  mount: Mount;
  files: FilesApi;
  /** Its folder in its mount: "" for the mount's root, else "/apps/site". */
  folder: string;
  /** The projects' folders inside it, whose files are theirs. */
  nested: string[];
}

/** Every place: the projects, and each mount's root unless a project is there. */
async function placesOf(ws: Workspace): Promise<Map<string, Place>> {
  const projects = ws.registry.has(Projects.id) ? await ws.require(Projects).list({}) : [];
  const places = new Map<string, Place>();
  for (const mount of ws.storages()) {
    const files = mount.get(ProjectFiles)?.files;
    if (!files) continue;
    const root = trim(mount.root);
    const names = new Map([[root, mount.name]]);
    for (const p of projects)
      if (under(trim(p.uri), root)) names.set(plainUri(trim(p.uri)), p.name);
    const uris = [...names.keys()];
    for (const [uri, name] of names)
      places.set(uri, {
        uri,
        name,
        mount,
        files,
        folder: uri.slice(root.length),
        nested: uris.filter((u) => u !== uri && under(u, uri)).map((u) => u.slice(uri.length + 1)),
      });
  }
  return places;
}

/** The keys of the tasks queued, in an engine's store. */
const QUEUE = "q\u0001";

/** An engine's store: in memory, written to `disk` as each commit comes, or together at
 * `flush` while it is held (a scan writes a row per file). */
class HeldKV implements KV {
  #mem = new MemKV();
  #disk: KV;
  #pending = new Map<string, string | undefined>();
  /** Runs before a commit is written: what its rows speak of is kept first. */
  #before: () => Promise<void>;
  held = false;
  /** The queued tasks that the engine is given when it next asks, in this order, once: it asks
   * again after it has put the queue right. None: all of them. */
  only?: [key: string, value: string][];

  private constructor(disk: KV, before: () => Promise<void>) {
    this.#disk = disk;
    this.#before = before;
  }

  static async open(disk: KV, before: () => Promise<void>): Promise<HeldKV> {
    const kv = new HeldKV(disk, before);
    const rows: KvWrite[] = [];
    for await (const [key, value] of disk.scan("")) rows.push({ key, value });
    await kv.#mem.commit(rows);
    return kv;
  }

  get = (key: string) => this.#mem.get(key);
  scan = (prefix: string, o?: { after?: string; limit?: number }) => {
    const { only } = this;
    if (!only || prefix !== QUEUE) return this.#mem.scan(prefix, o);
    this.only = undefined;
    return each(only);
  };

  async commit(writes: readonly KvWrite[]): Promise<boolean[]> {
    const applied = await this.#mem.commit(writes);
    writes.forEach(({ key, value }, i) => {
      if (applied[i]) this.#pending.set(key, value);
    });
    if (!this.held || this.#pending.size > SCAN_BATCH * 4) await this.flush();
    return applied;
  }

  async flush(): Promise<void> {
    if (!this.#pending.size) return;
    await this.#before();
    const writes = [...this.#pending].map(([key, value]) => ({ key, value }));
    this.#pending.clear();
    await this.#disk.commit(writes);
  }
}

async function* each<T>(items: Iterable<T>): AsyncGenerator<T> {
  yield* items;
}

/** Someone waiting for a place's products: of which builders (none named: all). */
interface Waiter {
  steps?: readonly string[];
  /** The files as they were when they asked are in the engine. */
  synced: boolean;
  resolve(): void;
  reject(e: unknown): void;
}

interface Entry {
  place: Place;
  engine?: BuildEngine;
  kv?: HeldKV;
  kept?: Kept;
  defs: BuilderDef[];
  /** Which step each builder is of. */
  stepOf: Map<string, string>;
  /** How many tasks of a step run at once, where it says so. */
  batches: Map<string, number>;
  /** What to sync before the next batch: every file, or these paths. */
  dirty: Set<string> | "all";
  /** The files reported changed, the last one last, while a step of theirs is queued: they go
   * before the others. */
  first: Set<string>;
  /** The files the batch that runs left for the next one, and when it takes no more. */
  later: Set<string>;
  batchEnd: number;
  /** Since when each file read was refused as busy; none: the last one was read. */
  refused?: number;
  /** The files to run every step on again: those at or under these paths. */
  forced: Set<string>;
  /** Its steps are to be asked for again. */
  stale?: boolean;
  scanned: number;
  /** The last scan did not take every file. */
  partial: boolean;
  waiters: Set<Waiter>;
  loop?: Promise<void>;
  /** The job that goes on with it. */
  job?: string;
}

interface Round {
  more: boolean;
  count: number;
  queued: number;
}

// Places are worked on one piece of work at a time, whichever workspace asks: when a fragment is
// installed, a new workspace replaces the old one while its last batch may still run. An engine
// is the store's only writer, so one opened for another workspace since is opened again.
const turns = new Map<string, Promise<unknown>>();
const owners = new Map<string, Entry>();

function exclusive<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (turns.get(key) ?? Promise.resolve()).then(fn);
  const settled = run.catch(() => {});
  turns.set(key, settled);
  void settled.then(() => {
    if (turns.get(key) === settled) turns.delete(key);
  });
  return run;
}

export class Chain {
  #ws: Workspace;
  #store: ChainStore;
  #places: Promise<Map<string, Place>> | undefined;
  /** The changes reported so far, being marked in their places. */
  #following: Promise<void> = Promise.resolve();
  #entries = new Map<string, Entry>();
  #listeners = new Set<(project: string) => void>();
  #swept: Promise<void> | undefined;
  #closed = false;
  #stop: (() => void) | undefined;

  constructor(ws: Workspace, store: ChainStore) {
    this.#ws = ws;
    this.#store = store;
    if (ws.registry.has(ProjectChanges.id))
      this.#stop = ws.require(ProjectChanges).subscribe(({ uris }) => this.#changed(uris));
  }

  /** The workspace is replaced: its waiters are answered with what there is, and it works no
   * more (its jobs go on, in the next one's chain). */
  release(): void {
    this.#closed = true;
    this.#stop?.();
    for (const entry of this.#entries.values()) {
      for (const w of entry.waiters) w.resolve();
      entry.waiters.clear();
      const key = this.#key(entry);
      if (owners.get(key) === entry) owners.delete(key);
    }
  }

  onChange(listener: (project: string) => void): () => void {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  // ---- what is asked of it ----

  async ready(project: string, steps?: readonly string[], again?: Again): Promise<void> {
    // a mount added or changed is no change of a file: the places are looked for again
    this.#places = undefined;
    const entry = await this.#entry(project);
    if (this.#closed) throw new Error(REPLACED);
    const path = again?.path ?? "";
    if (again?.force) entry.forced.add(path);
    if ((again && !path) || Date.now() - entry.scanned >= LIMITS.rescanMs) entry.dirty = "all";
    else if (path && entry.dirty !== "all") entry.dirty.add(path);
    await new Promise<void>((resolve, reject) => {
      entry.waiters.add({ ...(steps ? { steps } : {}), synced: false, resolve, reject });
      this.#work(entry);
    });
  }

  async state(project: string): Promise<ProductsState> {
    const { scanned, partial, loop, job } = await this.#entry(project);
    return { ...(scanned ? { scanned } : {}), partial, working: !!loop || !!job };
  }

  refresh(): void {
    for (const entry of this.#entries.values()) {
      // one being opened has perhaps asked its steps already
      entry.stale = true;
      if (entry.engine || entry.loop) this.#work(entry);
    }
  }

  async rows(project: string, collection: string): Promise<{ path: string; value: Json }[]> {
    const rows = await this.#read(project, (engine) => engine.list(collection));
    return rows.map(({ key, value }) => ({ path: key, value }));
  }

  async product<T>(project: string, kind: string, path: string): Promise<T | undefined> {
    const { place, kept } = await this.#entry(project);
    return (kept ?? new Kept(this.#store, place.uri)).read<T>(kind, path);
  }

  failures(project: string): Promise<StepFailure[]> {
    return this.#read(project, async (engine, entry) =>
      (await engine.deadLetters())
        .filter(({ builder, key }) => builder !== EXTRACT || !entry.later.has(key))
        .map(({ builder, key, error }) => ({
          step: entry.stepOf.get(builder) ?? builder,
          path: key === "*" ? "" : key,
          error,
        })),
    );
  }

  // ---- its job (workflow.ts) ----

  /** One step of a place's job: batches for a while; done when nothing is left. */
  async task(job: string, project: string): Promise<TaskDone> {
    const none = { done: true, tasks: [], count: 0, queued: 0 };
    this.#places = undefined;
    const place = (await this.#findPlaces()).get(trim(project));
    // the next step goes on in the workspace that replaces this one
    if (this.#closed) return { ...none, done: false };
    if (!place) return none;
    const entry = this.#entryOf(place);
    entry.job = job;
    const end = Date.now() + LIMITS.stepMs;
    let count = 0;
    let queued = 0;
    do {
      const round = await this.#round(entry);
      count += round.count;
      queued = round.queued;
      if (!round.more) {
        entry.job = undefined;
        return { ...none, count };
      }
    } while (Date.now() < end && !this.#closed);
    return { done: false, tasks: [], count, queued };
  }

  async finish(job: string, project: string): Promise<null> {
    await this.#ws
      .getFor(BuildJobs, undefined)
      ?.ended(jobKey(trim(project)), job)
      .catch(() => {});
    return null;
  }

  /** A job of this fragment ended. What a cancelled one left waits for the next change or the
   * next one who asks. */
  jobEnded(job: JobInfo): void {
    for (const entry of this.#entries.values()) if (entry.job === job.id) entry.job = undefined;
  }

  // ---- the places ----

  #findPlaces(): Promise<Map<string, Place>> {
    this.#places ??= placesOf(this.#ws);
    this.#places.catch(() => {
      this.#places = undefined;
    });
    return this.#places;
  }

  async #entry(project: string): Promise<Entry> {
    // what was written just before is reported in a microtask
    await Promise.resolve();
    await this.#following;
    const known = async () => (await this.#findPlaces()).get(trim(project));
    let place = await known();
    if (!place) {
      // a mount added or moved is no change of a file, which would have them looked for again
      this.#places = undefined;
      place = await known();
    }
    if (!place) throw new Error(`No project "${project}"`);
    return this.#entryOf(place);
  }

  #entryOf(place: Place): Entry {
    let entry = this.#entries.get(place.uri);
    if (!entry) {
      entry = {
        place,
        defs: [],
        stepOf: new Map(),
        batches: new Map(),
        dirty: "all",
        first: new Set(),
        later: new Set(),
        batchEnd: 0,
        forced: new Set(),
        scanned: 0,
        partial: false,
        waiters: new Set(),
      };
      this.#entries.set(place.uri, entry);
    }
    this.#place(entry, place);
    return entry;
  }

  /** A place as it is now: with other projects inside it, other files are its own. */
  #place(entry: Entry, place: Place): void {
    if (entry.place.nested.join("\n") !== place.nested.join("\n")) entry.dirty = "all";
    entry.place = place;
  }

  #changed(uris: readonly string[]): void {
    // any of them may add, move or remove a project: the places are looked for again (`Projects`
    // knows which changes can)
    this.#places = undefined;
    if (!this.#entries.size) return;
    this.#following = this.#following
      .then(() => this.#findPlaces())
      .then((places) => {
        for (const entry of [...this.#entries.values()]) {
          const place = places.get(entry.place.uri);
          if (place) this.#place(entry, place);
          else this.#drop(entry);
        }
        const touched = new Set([...this.#entries.values()].filter((e) => e.dirty === "all"));
        for (const uri of uris.map((u) => plainUri(trim(u)))) {
          let best: Entry | undefined;
          for (const place of places.values())
            if (under(uri, place.uri) && place.uri.length > (best?.place.uri.length ?? -1))
              best = this.#entries.get(place.uri) ?? ({ place } as Entry);
          // one no one has asked for is scanned when it is
          if (!best || this.#entries.get(best.place.uri) !== best) continue;
          const path = uri.slice(best.place.uri.length + 1);
          if (!path) best.dirty = "all";
          else {
            if (best.dirty !== "all") best.dirty.add(path);
            putFirst(best, path);
            // it waits for no more than the files being read now
            best.batchEnd = Math.min(best.batchEnd, Date.now());
          }
          touched.add(best);
        }
        for (const entry of touched) this.#work(entry);
      })
      .catch((e) => console.error(`${CHAIN}: a change was not followed:`, e));
  }

  /** A project is gone: so is what was made of it. */
  #drop(entry: Entry): void {
    this.#entries.delete(entry.place.uri);
    for (const w of entry.waiters) w.reject(new Error(`No project "${entry.place.uri}"`));
    entry.waiters.clear();
    void this.#exclusive(entry, () => this.#forget(entry.place.uri)).catch((e) =>
      console.error(`${CHAIN}: the products of ${entry.place.uri} were not removed:`, e),
    );
  }

  /** Whether this chain works no more on an entry: its project is gone, or the workspace. */
  #over = (entry: Entry) => this.#closed || this.#entries.get(entry.place.uri) !== entry;

  #key(entry: Entry): string {
    return `${this.#ws.id}|${entry.place.uri}`;
  }
  #exclusive<T>(entry: Entry, fn: () => Promise<T>): Promise<T> {
    return exclusive(this.#key(entry), fn);
  }

  #folderOf(place: Place): FilesApi {
    return new CompositeFilesApi(this.#store.files, folderName(place.uri));
  }

  async #forget(uri: string): Promise<void> {
    if (await this.#store.files.exists(folderName(uri)))
      await this.#store.files.remove(folderName(uri));
  }

  /** Once per wake: what was made of projects that are gone. */
  #sweep(): Promise<void> {
    this.#swept ??= (async () => {
      const places = await this.#findPlaces();
      if (!(await this.#store.files.exists(ROOT))) return;
      const kept = new Set([...places.keys()].map(folderName));
      for await (const e of this.#store.files.list(ROOT)) {
        const path = `${ROOT}/${e.path.split("/").pop()}`;
        if (!kept.has(path)) await this.#store.files.remove(path);
      }
    })().catch((e) => console.error(`${CHAIN}: old products were not removed:`, e));
    return this.#swept;
  }

  // ---- the work ----

  /** Works on a place until nothing is left, or a job goes on with it. One loop at a time. */
  #work(entry: Entry): void {
    if (entry.loop || this.#over(entry)) return;
    entry.loop = this.#loop(entry)
      .catch((e) => {
        for (const w of entry.waiters) w.reject(e);
        if (!entry.waiters.size) console.error(`${CHAIN}: ${entry.place.uri} failed:`, e);
        entry.waiters.clear();
      })
      .finally(() => {
        entry.loop = undefined;
        // what came as it ended
        if (entry.waiters.size || (entry.engine && entry.dirty !== "all" && entry.dirty.size))
          this.#work(entry);
      });
  }

  async #loop(entry: Entry): Promise<void> {
    await this.#sweep();
    const end = Date.now() + LIMITS.budgetMs;
    let handed = false;
    for (;;) {
      if (this.#over(entry)) return;
      const { more } = await this.#round(entry);
      if (!more) return;
      if (Date.now() < end) continue;
      // long work outlives the runtime's sleep as a job; the loop goes on only for who waits
      if (!handed) handed = await this.#hand(entry);
      if (handed && !entry.waiters.size) return;
    }
  }

  /** Whether a job goes on with the place: one that runs, or a new one. */
  async #hand(entry: Entry): Promise<boolean> {
    if (entry.job) return true;
    const jobs = this.#ws.getFor(BuildJobs, undefined);
    if (!jobs || !this.#ws.registry.has(Jobs.id)) return false;
    const { uri, name } = entry.place;
    try {
      const active = await jobs.active(jobKey(uri));
      const running = active
        ? await this.#ws
            .require(Jobs)
            .get(active)
            .catch(() => undefined)
        : undefined;
      if (active && running && running.ended === undefined) entry.job = active;
      else {
        const params = { builder: CHAIN, project: uri };
        entry.job = await jobs.start(await this.#title(name), jobKey(uri), params);
      }
      return true;
    } catch (e) {
      console.error(`${CHAIN}: no job goes on with ${uri}:`, e);
      return false;
    }
  }

  async #title(project: string): Promise<string> {
    const english = NOTICES["chain.title"];
    if (!this.#ws.registry.has(L10n.id)) return english.replace("{project}", project);
    const t = await this.#ws.require(L10n).translator(ID);
    return t("chain.title", english, { project });
  }

  /** The files synced, then one batch of tasks. */
  async #round(entry: Entry): Promise<Round> {
    try {
      // opened in a turn of its own: who reads the rows does not wait for the first batch
      if (!entry.engine && !this.#over(entry))
        await this.#exclusive(entry, async () => {
          if (!this.#over(entry)) await this.#open(entry);
        });
      return await this.#batch(entry);
    } catch (e) {
      // what is in memory may be ahead of what is written: opened again from there
      entry.engine = undefined;
      throw e;
    }
  }

  #batch(entry: Entry): Promise<Round> {
    return this.#exclusive(entry, async () => {
      if (this.#over(entry)) return { more: this.#closed, count: 0, queued: 0 };
      const engine = await this.#open(entry);
      const waiting = [...entry.waiters];
      const dirty = entry.dirty;
      if (dirty === "all" || dirty.size) {
        entry.dirty = new Set();
        try {
          await this.#sync(entry, engine, dirty);
        } catch (e) {
          entry.dirty = "all";
          throw e;
        }
      }
      if (entry.forced.size) {
        const paths = [...entry.forced];
        entry.forced.clear();
        await this.#runAgain(entry, engine, paths);
      }
      for (const w of waiting) w.synced = true;
      let queued = await this.#settle(entry, engine);
      if (!queued.size) return { more: this.#left(entry), count: 0, queued: 0 };
      const kv = entry.kv as HeldKV;
      const first = await firstOf(entry);
      const [builder] = first ?? (await queuedIn(kv, 1))[0] ?? [];
      const steps = engine.steps({ maxTasks: this.#batchOf(entry, builder) });
      let count = 0;
      entry.later.clear();
      entry.batchEnd = Date.now() + Math.min(LIMITS.batchMs, first ? LIMITS.firstMs : Infinity);
      try {
        kv.only = first?.[1];
        const next = await steps.next();
        if (!next.done) {
          const failed = next.value.failed - entry.later.size;
          count = next.value.tasks - next.value.released - entry.later.size;
          if (failed) console.warn(`${next.value.builder}: ${failed} files failed in a project`);
        }
      } finally {
        kv.only = undefined;
        await steps.return(undefined as never);
      }
      if (entry.later.size) await this.#putBack(entry, engine);
      queued = await this.#settle(entry, engine);
      if (count)
        for (const listener of [...this.#listeners])
          try {
            listener(entry.place.uri);
          } catch (e) {
            console.error(`${CHAIN}: a listener failed:`, e);
          }
      const left = [...queued.values()].reduce((n, q) => n + q, 0);
      return { more: left > 0 || this.#left(entry), count, queued: left };
    });
  }

  /** Queues the files that the batch left for the next one. */
  async #putBack(entry: Entry, engine: BuildEngine): Promise<void> {
    const kv = entry.kv as HeldKV;
    kv.held = true;
    try {
      for (const path of entry.later) await engine.requeue(EXTRACT, path);
    } finally {
      entry.later.clear();
      kv.held = false;
      await kv.flush();
    }
  }

  /** Queues every step for the files at or under `paths`. */
  async #runAgain(entry: Entry, engine: BuildEngine, paths: string[]): Promise<void> {
    const kv = entry.kv as HeldKV;
    kv.held = true;
    try {
      for (const { id, kind, inputs } of entry.defs) {
        if (paths.includes("")) await engine.invalidate(id);
        else if (kind !== "reduce")
          for (const input of inputs)
            for (const key of await engine.keys(input))
              if (paths.some((path) => under(key, path))) await engine.requeue(id, key);
      }
    } finally {
      kv.held = false;
      await kv.flush();
    }
  }

  /** How many tasks of a builder run at once: as many as its step allows. */
  #batchOf(entry: Entry, builder = ""): number {
    const batch = entry.batches.get(entry.stepOf.get(builder) ?? "");
    return Math.min(BATCH, Math.max(1, Math.floor(batch ?? BATCH) || 1));
  }

  #left = (entry: Entry) =>
    entry.dirty === "all" || entry.dirty.size > 0 || [...entry.waiters].some((w) => !w.synced);

  /** Answers those whose steps have nothing left to do; what is queued, by builder. */
  async #settle(entry: Entry, engine: BuildEngine): Promise<Map<string, number>> {
    const queued = new Map(Object.entries((await engine.status()).queued));
    if (!queued.size) forgetFirst(entry, () => false);
    for (const w of [...entry.waiters]) {
      if (!w.synced) continue;
      const wanted = w.steps ? upstream(entry, w.steps) : undefined;
      if ([...queued.keys()].some((b) => !wanted || wanted.has(b))) continue;
      entry.waiters.delete(w);
      w.resolve();
    }
    return queued;
  }

  /** Reads a place's engine, opened if need be. An open one is read as it is, in memory: a batch
   * that runs may take long. */
  async #read<T>(project: string, read: (e: BuildEngine, entry: Entry) => Promise<T>): Promise<T> {
    const entry = await this.#entry(project);
    if (entry.engine && (this.#closed || owners.get(this.#key(entry)) === entry))
      return read(entry.engine, entry);
    return this.#exclusive(entry, async () => read(await this.#open(entry), entry));
  }

  async #open(entry: Entry): Promise<BuildEngine> {
    const key = this.#key(entry);
    if (entry.engine && !entry.stale && owners.get(key) === entry) return entry.engine;
    if (this.#closed) throw new Error(REPLACED);
    entry.stale = false;
    owners.set(key, entry);
    const folder = this.#folderOf(entry.place);
    const kept = new Kept(this.#store, entry.place.uri);
    entry.kept = kept;
    const kv = await HeldKV.open(await FilesKV.open(folder, "/state"), () => kept.flush());
    const versions: Record<string, string> = {};
    const defs: BuilderDef[] = [];
    entry.stepOf = new Map();
    entry.batches = new Map();
    for (const { spec, version } of await this.#steps(entry)) {
      if (spec.batch !== undefined) entry.batches.set(spec.id, spec.batch);
      const target: StepTarget = {
        project: { name: entry.place.name, uri: entry.place.uri },
        storage: new CompositeFilesApi(folder, stepFolder(spec.id)),
        sections: (path) => kept.read(CONTENT, path),
        pieces: (path) => kept.read(PIECES, path),
      };
      for (const def of await spec.builders(target)) {
        if (!under(def.id, spec.id)) throw new Error(`"${def.id}" is no builder of "${spec.id}"`);
        defs.push(def);
        entry.stepOf.set(def.id, spec.id);
        versions[def.id] = version;
      }
    }
    const engine = await createBuildEngine({
      builders: defs,
      persistence: { kind: "custom", store: kv },
      maxAttempts: 1,
      batchSize: BATCH,
      concurrency: 4,
    });
    // a new step, or a new version of one, runs again (a step that was away missed what changed)
    const before = JSON.parse((await readText(folder, VERSIONS)) ?? "{}") as typeof versions;
    const stale = defs.filter((d) => before[d.id] !== versions[d.id]);
    for (const id of new Set(stale.map((d) => entry.stepOf.get(d.id) as string)))
      if (await folder.exists(stepFolder(id))) await folder.remove(stepFolder(id));
    for (const { id } of stale) await engine.invalidate(id);
    if (JSON.stringify(before) !== JSON.stringify(versions))
      await writeBytes(folder, VERSIONS, JSON.stringify(versions));
    // A task may have written its products and not its row (the host stopped, the disk was full).
    // Its input back as it was, the engine would skip it: it runs again whatever it reads.
    // Written together: a large project has thousands.
    kv.held = true;
    try {
      const queued: [key: string, value: string][] = [];
      for await (const row of kv.scan(QUEUE)) queued.push(row);
      for (const [key, value] of queued) {
        const [, , builder = "", task = ""] = key.split("\u0001");
        if (!entry.stepOf.has(builder)) continue;
        await engine.requeue(builder, task);
        // with a step more or less, its place in the queue is another: the old one goes
        await kv.commit([{ key, ifValue: value }]);
      }
      // what failed is tried once more in each wake
      for (const { builder, key } of await engine.deadLetters())
        if (entry.stepOf.has(builder)) await engine.requeue(builder, key);
    } finally {
      kv.held = false;
      await kv.flush();
    }
    entry.defs = defs;
    entry.kv = kv;
    entry.engine = engine;
    return engine;
  }

  /** The ids of the steps installed: this fragment's two, then the others'. */
  get steps(): string[] {
    const others = this.#ws.registry.match(this.#ws, Step.id).flatMap((p) => {
      const spec = p.create(this.#ws) as StepSpec | undefined;
      return spec?.id && under(spec.id, p.source) ? [spec.id] : [];
    });
    return [...new Set([EXTRACT, SPLIT, ...others])];
  }

  /** The steps: this fragment's two, then the others', each once. */
  async #steps(entry: Entry): Promise<{ spec: StepSpec; version: string }[]> {
    const ws = this.#ws;
    // a fragment that reads another kind of file, or another version of one, reads them again
    const readers = ws.registry
      .providers()
      .filter((p) => p.id === MarkdownAdapter.id)
      .map((p) => [p.source, p.priority ?? 0, p.mime ?? [], p.extensions ?? [], p.facts ?? {}]);
    const own = [this.#extract(entry), this.#split(entry)];
    const steps = own.map((spec) => ({
      spec,
      version: JSON.stringify(spec.id === EXTRACT ? [spec.version, readers] : [spec.version]),
    }));
    for (const p of ws.registry.match(ws, Step.id)) {
      const spec = p.create(ws) as StepSpec | undefined;
      if (!spec?.id) continue;
      if (!under(spec.id, p.source) || steps.some((s) => s.spec.id === spec.id)) {
        console.warn(`${p.source} contributes the step "${spec.id}", not its own or twice`);
        continue;
      }
      const version =
        typeof spec.version === "function"
          ? await spec.version({ name: entry.place.name, uri: entry.place.uri })
          : spec.version;
      steps.push({ spec, version: JSON.stringify([version ?? ""]) });
    }
    return steps;
  }

  /** Reads each file as a document, whatever its type. */
  #extract(entry: Entry): StepSpec {
    const kept = entry.kept as Kept;
    const extract = (uri: string) => this.#readFile(entry, uri);
    return {
      id: EXTRACT,
      version: "1",
      builders: ({ project }) => [
        {
          id: EXTRACT,
          inputs: [SOURCES],
          outputs: [CONTENT],
          async run(ctx) {
            await ctx.get(SOURCES, ctx.key);
            const read = await extract(uriPath(`${project.uri}/${ctx.key}`));
            if (read === "later" || read === "refused") {
              if (read === "refused") putBehind(entry, ctx.key);
              // the engine knows only failed tasks: the batch queues it again
              entry.later.add(ctx.key);
              throw new Error("Read in a later batch");
            }
            if (read.sections) {
              const { hash, count } = kept.write(CONTENT, ctx.key, read.sections);
              ctx.emit(CONTENT, ctx.key, { hash, sections: count } satisfies ContentRow);
              return;
            }
            kept.remove(CONTENT, ctx.key);
            if (read.unread) ctx.emit(CONTENT, ctx.key, { unread: read.unread });
          },
          dispose: (key) => kept.remove(CONTENT, key),
        },
      ],
    };
  }

  /** A file's sections, or why it has none. One refused because too many are being read now is
   * asked for again, the chain itself asking for several at once; "later", or "refused" when it was:
   * in the next batch, so that this one is written, and holds up nobody who waits for the place. */
  async #readFile(entry: Entry, uri: string): Promise<Extracted | "later" | "refused"> {
    for (let asked = false; ; asked = true) {
      if (this.#over(entry) || Date.now() >= entry.batchEnd) return asked ? "refused" : "later";
      const read = await extractNow(this.#ws, uri).catch((e) => {
        // it had its turn
        entry.refused = undefined;
        throw e;
      });
      if (read.unread !== "busy") {
        entry.refused = undefined;
        return read;
      }
      entry.refused ??= Date.now();
      if (Date.now() - entry.refused >= LIMITS.busyFor) {
        // the next ones have their time too
        entry.refused = undefined;
        // no fact about the file, so not kept as one: a failed task runs again in the next wake
        throw new Error(`${uri} was not read: too many files are being read`);
      }
      await new Promise((next) => setTimeout(next, LIMITS.busyMs));
    }
  }

  /** Cuts what "extract" read into pieces. */
  #split(entry: Entry): StepSpec {
    const kept = entry.kept as Kept;
    return {
      id: SPLIT,
      version: "1",
      builders: ({ sections }) => [
        {
          id: SPLIT,
          inputs: [CONTENT],
          outputs: [PIECES],
          async run(ctx) {
            const row = (await ctx.get(CONTENT, ctx.key)) as ContentRow | undefined;
            const read = row && "hash" in row ? await sections(ctx.key) : undefined;
            if (!read) return kept.remove(PIECES, ctx.key);
            const { hash, count } = kept.write(PIECES, ctx.key, piecesOf(read));
            ctx.emit(PIECES, ctx.key, { hash, pieces: count } satisfies PiecesRow);
          },
          dispose: (key) => kept.remove(PIECES, key),
        },
      ],
    };
  }

  /** Mirrors a place's files into the engine: all of them, or those at or under `paths`. A file
   * someone reported is read again even when its size and time are the same. */
  async #sync(entry: Entry, engine: BuildEngine, paths: Set<string> | "all"): Promise<void> {
    const { place } = entry;
    const { files, folder, nested } = place;
    const kv = entry.kv as HeldKV;
    const mine = (path: string) =>
      !path.split("/").some(skipped) && !RESERVED.test(path) && !nested.some((n) => under(path, n));
    const known = new Set(await engine.keys(SOURCES));
    let count = 0;
    for (const path of known) if (!neverText(path)) count++;
    let truncated = false;
    let walked = 0;
    const put = async (path: string, size = 0, mtime = 0, reported = false) => {
      if (!known.has(path) && !neverText(path)) {
        if (count >= LIMITS.files) {
          truncated = true;
          return;
        }
        count++;
      }
      const before = (await engine.get(SOURCES, path)) as Source | undefined;
      // code read before its symbols were sections is read again
      const symbols = isCode(path.slice(path.lastIndexOf(".") + 1).toLowerCase());
      const same =
        before?.size === size && before.mtime === mtime && (!symbols || !!before.symbols);
      if (same && !reported) return;
      await engine.put(SOURCES, path, {
        size,
        mtime,
        n: (before?.n ?? 0) + 1,
        ...(symbols ? { symbols } : {}),
      } satisfies Source);
    };
    const remove = async (path: string) => {
      if ((await engine.remove(SOURCES, path)) && !neverText(path)) count--;
    };
    /** Removes those a walk did not see; one that stopped early may not have come to them. */
    const removeUnseen = async (unseen: string[]) => {
      let room = false;
      for (const path of unseen) {
        if (truncated && (await files.stats(`${folder}/${path}`))) continue;
        await remove(path);
        room = true;
      }
      // there is room again for some that were left out
      if (truncated && room) entry.dirty = "all";
    };
    /** The files under a folder, up to the limit: a mount may hold any number of them. */
    const walk = async (dir: string, seen: Set<string>, reported: boolean): Promise<void> => {
      const stack = [dir];
      while (stack.length) {
        const at = stack.pop() as string;
        for await (const e of files.list(`${folder}/${at}`.replace(/\/$/, "") || "/")) {
          if (++walked > LIMITS.files * WALKED) truncated = true;
          if (truncated) return;
          const path = `${at ? `${at}/` : ""}${e.path.split("/").pop()}`;
          if (!mine(path)) continue;
          if (e.kind === "directory") stack.push(path);
          else {
            seen.add(path);
            await put(path, e.size, e.lastModified, reported);
          }
        }
      }
    };
    kv.held = true;
    try {
      if (paths === "all") {
        const seen = new Set<string>();
        await walk("", seen, false);
        await removeUnseen([...known].filter((path) => !seen.has(path)));
        entry.scanned = Date.now();
        entry.partial = truncated;
      } else {
        for (const path of paths) {
          if (!mine(path)) continue;
          const stats = await files.stats(`${folder}/${path}`);
          const seen = new Set<string>();
          if (stats?.kind === "directory") await walk(path, seen, false);
          else if (stats) {
            seen.add(path);
            await put(path, stats.size, stats.lastModified, true);
          }
          await removeUnseen([...known].filter((k) => under(k, path) && !seen.has(k)));
        }
        entry.partial ||= truncated;
      }
      if (truncated)
        console.warn(
          `${CHAIN}: ${place.uri} has more than ${LIMITS.files} files: the rest is left out`,
        );
    } finally {
      kv.held = false;
      await kv.flush();
    }
  }
}

type Unread = Extract<ContentRow, { unread: unknown }>["unread"];

/** A file as the engine knows it; `n` counts the times it was reported changed. */
type Source = { size: number; mtime: number; n: number; symbols?: true };

/** The builders of `steps` and all those they build on. */
function upstream(entry: Entry, steps: readonly string[]): Set<string> {
  const wanted = new Set<string>();
  const add = (def: BuilderDef) => {
    if (wanted.has(def.id)) return;
    wanted.add(def.id);
    const read = [...def.inputs, ...(def.reads ?? [])];
    for (const d of entry.defs) if (d.outputs.some((o) => read.includes(o))) add(d);
  };
  for (const def of entry.defs) if (steps.includes(entry.stepOf.get(def.id) ?? "")) add(def);
  return wanted;
}

/** `path` goes before the files changed until now. */
function putFirst({ first }: Entry, path: string): void {
  first.delete(path);
  first.add(path);
  for (const old of first) {
    if (first.size <= FIRST) break;
    first.delete(old);
  }
}

/** Those with nothing queued any more are not first, unless they changed just now. */
function forgetFirst({ first, dirty }: Entry, queued: (path: string) => boolean): void {
  if (dirty === "all") return;
  for (const path of first) if (!queued(path) && !dirty.has(path)) first.delete(path);
}

/** `path` goes after the files that changed since: it could not be read now. */
function putBehind({ first }: Entry, path: string): void {
  if (!first.delete(path)) return;
  const others = [...first];
  first.clear();
  for (const p of [path, ...others]) first.add(p);
}

/** The tasks to run before the others: a step of the files changed last, the last one first. What
 * is read goes through its quick steps before another is read, so none waits for a slow file. A step
 * that says it is slow (`batch`) comes in its turn, with these files before the others. */
async function firstOf(entry: Entry): Promise<[string, HeldKV["only"]] | undefined> {
  const { first } = entry;
  if (!first.size) return undefined;
  /** The next task of each of them, with its builder. */
  const next = new Map<string, [builder: string, row: [key: string, value: string]]>();
  const reduces = new Set(entry.defs.filter((d) => d.kind === "reduce").map((d) => d.id));
  let turn: string | undefined;
  for await (const row of (entry.kv as HeldKV).scan(QUEUE)) {
    const [, , builder = "", task = ""] = row[0].split("\u0001");
    if (!entry.stepOf.has(builder)) continue;
    turn ??= builder;
    if (first.has(task) && !next.has(task) && !reduces.has(builder)) next.set(task, [builder, row]);
  }
  forgetFirst(entry, (path) => next.has(path));
  const tasks = [...first].reverse().flatMap((path) => {
    const task = next.get(path);
    return task ? [task] : [];
  });
  const slow = (builder: string) => entry.batches.has(entry.stepOf.get(builder) as string);
  const [builder] =
    tasks.find(([b]) => b !== EXTRACT && !slow(b)) ??
    tasks.find(([b]) => b === EXTRACT) ??
    tasks.find(([b]) => b === turn) ??
    [];
  if (builder === undefined) return undefined;
  return [builder, tasks.filter(([b]) => b === builder).map(([, row]) => row)];
}

/** The tasks queued in an engine's store, `[builder, task]`: its rows "q", rank, builder, task
 * (webrun-builder's keys, which it reads out as counts only), in the order they run. */
async function queuedIn(kv: KV, limit?: number): Promise<[builder: string, task: string][]> {
  const tasks: [string, string][] = [];
  for await (const [key] of kv.scan(QUEUE, limit ? { limit } : undefined)) {
    const [, , builder, task] = key.split("\u0001");
    if (builder && task !== undefined) tasks.push([builder, task]);
  }
  return tasks;
}

const jobKey = (uri: string) => `${CHAIN}|${uri}`;

// ---- what is kept of a file ------------------------------------------------------------------

const ROOT = "/chain";
const VERSIONS = "/versions.json";
const folderName = (uri: string) => `${ROOT}/${encodeURIComponent(uri)}`;
const stepFolder = (id: string) => `/steps/${encodeURIComponent(id)}`;

/** The largest call that writes products, in characters. */
const PUT_MAX = 4_000_000;
/** How much of what was just written is kept in memory, in characters: the next steps read it. */
const RECENT_MAX = 16_000_000;

/** What the chain's two steps keep of a place's files, beside the engine's rows. It is written
 * with the batch that made it, just before its rows: a call for each file would be most of the
 * time a project takes. */
class Kept {
  #store: ChainStore;
  #folder: string;
  #pending = new Map<string, string | null>();
  /** Written or being written, the oldest first. */
  #recent = new Map<string, string | null>();
  #recentSize = 0;

  constructor(store: ChainStore, uri: string) {
    this.#store = store;
    this.#folder = folderName(uri);
  }

  #path = (kind: string, path: string) =>
    `${this.#folder}/${kind}/${encodeURIComponent(path)}.json`;

  async read<T>(kind: string, path: string): Promise<T | undefined> {
    const at = this.#path(kind, path);
    let text: string | null | undefined;
    if (this.#pending.has(at)) text = this.#pending.get(at);
    else if (this.#recent.has(at)) text = this.#recent.get(at);
    else text = await readText(this.#store.files, at);
    return text === undefined || text === null ? undefined : (JSON.parse(text) as T);
  }

  /** Keeps a list made of a file: its fingerprint and its length. */
  write(kind: string, path: string, list: readonly unknown[]): { hash: string; count: number } {
    const text = JSON.stringify(list);
    this.#pending.set(this.#path(kind, path), text);
    return { hash: `${hashOf(text)}-${text.length}`, count: list.length };
  }

  remove(kind: string, path: string): void {
    this.#pending.set(this.#path(kind, path), null);
  }

  async flush(): Promise<void> {
    if (!this.#pending.size) return;
    const writing = this.#pending;
    this.#pending = new Map();
    for (const [path, text] of writing) {
      this.#recentSize += (text?.length ?? 0) - (this.#recent.get(path)?.length ?? 0);
      this.#recent.delete(path);
      this.#recent.set(path, text);
    }
    let batch: [string, string | null][] = [];
    let size = 0;
    for (const [path, text] of writing) {
      if (size && size + (text?.length ?? 0) > PUT_MAX) {
        await this.#store.put(batch);
        batch = [];
        size = 0;
      }
      batch.push([path, text]);
      size += text?.length ?? 0;
    }
    if (batch.length) await this.#store.put(batch);
    for (const [path, text] of this.#recent) {
      if (this.#recentSize <= RECENT_MAX) break;
      this.#recent.delete(path);
      this.#recentSize -= text?.length ?? 0;
    }
  }
}

/** A file's sections, or why it has none (neither: the file is gone). */
type Extracted = { sections?: StoredSection[]; unread?: Unread };

async function extractNow(ws: Workspace, uri: string): Promise<Extracted> {
  const reader = ws.resource(uri).get(MarkdownAdapter);
  if (!reader) return { unread: "kind" };
  try {
    const document = await reader.document();
    if (!document) return {};
    return {
      sections: document.sections.map(({ key, title, level, place, code }) => ({
        key,
        title,
        level,
        place,
        ...(code ? { code } : {}),
        markdown: document.markdown(key),
      })),
    };
  } catch (e) {
    const reason = unreadableReason(e);
    if (!reason) throw e;
    return { unread: reason };
  }
}

// ---- the workspace's chain, and its products as a caller reads them --------------------------

const chains = new WeakMap<Workspace, Chain>();

/** The workspace's chain, made on first use. */
export function chainOf(ws: Workspace): Chain {
  let chain = chains.get(ws);
  if (!chain) {
    chain = new Chain(ws, ws.requireFor(ChainStorage, undefined));
    chains.set(ws, chain);
  }
  return chain;
}
/** The workspace's chain, if anyone has used it. */
export const startedChain = (ws: Workspace): Chain | undefined => chains.get(ws);

/** The products as `caller` reads them (none: the runtime, all of them). */
export function productsOf(ws: Workspace, caller?: string): ProductsApi {
  const chain = () => chainOf(ws);
  const access = caller ? ws.require(Access).of({ caller }) : () => "admin" as const;
  const sees = (project: string, path = "") =>
    access(uriPath(path ? `${trim(project)}/${path}` : trim(project))) !== "hidden";
  /** The chain, for a project the caller sees: another answers as one that does not exist. */
  const on = (project: string) => {
    if (!sees(project)) throw new Error(`No project "${project}"`);
    return chain();
  };
  const product = async <T>(project: string, kind: string, path: string) => {
    const chain = on(project);
    // a project that is not there fails for a hidden file too
    const found = await chain.product<T>(project, kind, path);
    return sees(project, path) ? found : undefined;
  };
  return {
    ready: async (project, steps, again) => on(project).ready(project, steps, again),
    state: async (project) => on(project).state(project),
    refresh: () => chain().refresh(),
    rows: async <T>(project: string, collection: string) =>
      (await on(project).rows(project, collection)).filter((r) => sees(project, r.path)) as {
        path: string;
        value: T;
      }[],
    sections: (project, path) => product<StoredSection[]>(project, CONTENT, path),
    pieces: (project, path) => product<DocumentPiece[]>(project, PIECES, path),
    failures: async (project) =>
      (await on(project).failures(project)).filter((f) => sees(project, f.path)),
    onChange: (listener) =>
      chain().onChange((project) => {
        if (sees(project)) listener(project);
      }),
  };
}
