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
// runtime's sleep. Whoever works on a place takes its turn (`exclusive`). The files are read apart
// from the batches (reading.ts), several at once: a batch writes what was read meanwhile.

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
  type TaskContext,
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
import { CHAIN } from "./chain-id.js";
import { piecesOf } from "./pieces.js";
import { breathe, Reads, sleep, Tries, upTo, type Wanted } from "./reading.js";
import { NOTICES } from "./texts.js";
import type { TaskDone } from "./workflow.js";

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
 * before a job goes on (at once with more tasks than `most`, so that they outlive the host), and how long one step of that job lasts, whatever it waits for: a host may
 * start one that takes ten seconds again. How often a file refused as busy is asked for again, and
 * for how long while no other file of the place is read either. How long files are read before what
 * was read is written. How many are read at once, and how long one may take. How often a storage
 * that does not answer is asked again, and for how long its job waits for it. How often a task may
 * end the host before it is set aside. */
export const LIMITS = {
  rescanMs: 60_000,
  files: 5000,
  budgetMs: 3000,
  most: 100,
  stepMs: 4000,
  busyMs: 200,
  busyFor: 120_000,
  batchMs: 10_000,
  parallel: 4,
  fileMs: 180_000,
  awayMs: 2000,
  awayFor: 600_000,
  tries: 3,
};
/** Tasks committed together. */
const BATCH = 32;
/** How many of the files changed last go before the others: more of them are a copy or a checkout,
 * whose files wait for each other as those of a first scan do. */
const FIRST = 32;
/** The change of a file, since someone waits, from which on they don't wait for it. */
const LATER = 3;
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
  /** How often a file changed after that. Once nothing was left to do on it, or from the third time
   * on, they don't wait for it (`LATER`): one that is saved again and again never ends. */
  later: Map<string, number>;
  resolve(): void;
  reject(e: unknown): void;
}

interface Entry {
  place: Place;
  engine?: BuildEngine;
  kv?: HeldKV;
  kept?: Kept;
  tries?: Tries;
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
  /** Its files being read; until when a batch waits for them. */
  reads: Reads<Extracted>;
  batchEnd: number;
  /** What its job waits for, as it goes on beyond a step. */
  held: { work?: Promise<Round> };
  queued: number;
  /** Since when its storage does not answer. */
  away?: number;
  /** The tasks that ended the host too often: they are not run, and fail. */
  aside: Set<string>;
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

/** A place's storage does not answer: its page is closed, its server is down. Its work waits. */
class Away extends Error {}

// Places are worked on one piece of work at a time, whichever workspace asks: when a fragment is
// installed, a new workspace replaces the old one while its last batch may still run. An engine
// is the store's only writer, so one opened for another workspace since is opened again.
const turns = new Map<string, Promise<unknown>>();
const owners = new Map<string, Entry>();
/** The places opened since the host started: what was running before then ended with it. */
const opened = new Set<string>();
/** For a test: the next places are opened as after the end of the host. */
export const hostEnded = () => {
  opened.clear();
  turns.clear();
};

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
      entry.reads.stop();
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
      entry.waiters.add({
        ...(steps ? { steps } : {}),
        synced: false,
        later: new Map(),
        resolve,
        reject,
      });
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
      (await engine.deadLetters()).map(({ builder, key, error }) => ({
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
    do {
      let round: Round | undefined;
      try {
        round = await upTo(entry.held, () => this.#round(entry), end - Date.now());
      } catch (e) {
        if (!(e instanceof Away)) throw e;
        // it goes on when the storage is back; not back for long, when someone asks
        if (Date.now() - (entry.away ?? 0) >= LIMITS.awayFor) {
          entry.job = undefined;
          return { ...none, count };
        }
        await sleep(Math.max(0, end - Date.now()));
        break;
      }
      // it goes on, and the next step waits for it
      if (!round) break;
      count += round.count;
      if (!round.more) {
        entry.job = undefined;
        return { ...none, count };
      }
    } while (Date.now() < end && !this.#closed);
    return { done: false, tasks: [], count, queued: entry.queued };
  }

  async finish(job: string, project: string): Promise<null> {
    await this.#ws
      .getFor(BuildJobs, undefined)
      ?.ended(jobKey(trim(project)), job)
      .catch(() => {});
    // a job that ended before the work did: another one goes on
    const entry = this.#entries.get(trim(project));
    if (entry?.engine && entry.queued && entry.away === undefined) {
      entry.job = undefined;
      this.#work(entry);
    }
    return null;
  }

  /** A job of this fragment ended. What a cancelled one left waits for the next change or the
   * next one who asks. */
  jobEnded(job: JobInfo): void {
    for (const entry of this.#entries.values())
      if (entry.job === job.id) {
        entry.job = undefined;
        entry.held = {};
      }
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
        reads: this.#reads(place.uri),
        batchEnd: 0,
        held: {},
        aside: new Set(),
        queued: 0,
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
            best.reads.wake();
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
    entry.reads.stop();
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
        const changed = entry.stale || (entry.dirty !== "all" && entry.dirty.size);
        if (entry.waiters.size || (entry.engine && changed)) this.#work(entry);
      });
  }

  async #loop(entry: Entry): Promise<void> {
    await this.#sweep();
    const end = Date.now() + LIMITS.budgetMs;
    let handed = false;
    for (;;) {
      if (this.#over(entry)) return;
      let away: Away | undefined;
      const { more } = await this.#round(entry).catch((e) => {
        if (!(e instanceof Away)) throw e;
        away = e;
        return { more: true };
      });
      if (!more) return;
      if (away) {
        // who asks is answered with what there is; a job waits for the storage
        for (const w of entry.waiters) entry.scanned ? w.resolve() : w.reject(away);
        entry.waiters.clear();
        if (entry.scanned) await this.#hand(entry);
        return;
      }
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
      const round = await this.#batch(entry);
      entry.away = undefined;
      return round;
    } catch (e) {
      const away = e instanceof Away;
      // what is in memory may be ahead of what is written: opened again from there
      if (!away) entry.engine = undefined;
      if (!away && (this.#over(entry) || !(await this.#isAway(entry.place)))) throw e;
      entry.away ??= Date.now();
      throw away ? e : new Away(e instanceof Error ? e.message : String(e), { cause: e });
    }
  }

  /** Whether the storage of a place does not answer, for whatever reason. */
  async #isAway({ files, folder }: Place): Promise<boolean> {
    const answers = files.stats(folder || "/").then(
      () => ({ here: true }),
      () => ({ here: false }),
    );
    const told = await upTo({}, () => answers, LIMITS.fileMs / 6);
    return !told?.here;
  }

  #batch(entry: Entry): Promise<Round> {
    return this.#exclusive(entry, async () => {
      if (this.#over(entry)) return { more: this.#closed, count: 0, queued: 0 };
      const engine = await this.#open(entry);
      // its steps were to be asked for again while it was opened: who came since waits for those
      if (entry.stale) return { more: true, count: 0, queued: entry.queued };
      const waiting = [...entry.waiters];
      const dirty = entry.dirty;
      if (dirty === "all" || dirty.size) {
        entry.dirty = new Set();
        if (dirty !== "all") await this.#later(entry, dirty);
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
      if (!queued.size) {
        entry.reads.want([]);
        await entry.tries?.idle();
        return { more: this.#left(entry), count: 0, queued: 0 };
      }
      // before the first of many runs: what ends the host leaves a job that goes on
      if (entry.queued > LIMITS.most) await this.#hand(entry);
      const kv = entry.kv as HeldKV;
      const next = await this.#next(entry, engine);
      if (!next) return { more: true, count: 0, queued: entry.queued };
      const [builder, rows] = next;
      const steps = engine.steps({ maxTasks: rows.length });
      let count = 0;
      try {
        kv.only = rows;
        const done = await steps.next();
        if (!done.done) {
          const { failed, tasks, released } = done.value;
          count = tasks - released;
          if (failed) console.warn(`${done.value.builder}: ${failed} files failed in a project`);
        }
      } finally {
        kv.only = undefined;
        await steps.return(undefined as never);
      }
      // they ended, and not the host: but those set aside stay so
      const ended = rows.map(([key]) => taskOf(builder, taskIn(key)));
      await entry.tries?.done(ended.filter((task) => !entry.aside.has(task)));
      queued = await this.#settle(entry, engine);
      if (count)
        for (const listener of [...this.#listeners])
          try {
            listener(entry.place.uri);
          } catch (e) {
            console.error(`${CHAIN}: a listener failed:`, e);
          }
      const left = entry.queued;
      return { more: left > 0 || this.#left(entry), count, queued: left };
    });
  }

  /** The tasks to run now, of one builder; none, while only files being read are waited for. */
  async #next(entry: Entry, engine: BuildEngine): Promise<Turn | undefined> {
    const first = await firstOf(entry);
    const queue: Row[] = [];
    for await (const row of (entry.kv as HeldKV).scan(QUEUE)) queue.push(row);
    const turn = first?.[0] ?? builderIn(queue[0]?.[0] ?? "");
    const of = (builder: string) => queue.filter(([key]) => builderIn(key) === builder);
    if (turn !== EXTRACT)
      return this.#careful(entry, engine, turn, this.#beside(entry, turn, of(turn), first?.[1]));
    const files = of(EXTRACT);
    const read = await this.#readSome(entry, engine, files, first?.[1] ?? []);
    if (read.length) return [EXTRACT, read];
    if (entry.reads.awaySince !== undefined) throw new Away(`${entry.place.uri} does not answer`);
    if (entry.reads.left || this.#left(entry)) return undefined;
    // the last files take long: what was read goes on meanwhile, but what reads all of it
    const all = new Set(entry.defs.filter((d) => d.kind === "reduce").map((d) => d.id));
    const other = queue.map(([key]) => builderIn(key)).find((b) => b !== EXTRACT && !all.has(b));
    if (other) return this.#careful(entry, engine, other, of(other));
    await entry.reads.next(Math.min(LIMITS.batchMs, entry.batchEnd - Date.now()));
    return undefined;
  }

  /** The tasks of a quick step for the files just changed, and then the others of that step, as
   * many as there is room for: one that changes all the time would leave them no turn. */
  #beside(entry: Entry, builder: string, rows: Row[], first?: readonly Row[]): Row[] {
    if (!first) return rows;
    if (isSlow(entry, builder)) return [...first];
    const before = new Set(first.map(([key]) => key));
    return [...first, ...rows.filter(([key]) => !before.has(key))];
  }

  /** The first of a builder's tasks, as many as its step allows, written as running; what may end
   * the host comes last, and alone. */
  async #careful(
    entry: Entry,
    engine: BuildEngine,
    builder: string,
    rows: Row[],
  ): Promise<Turn | undefined> {
    const tries = entry.tries as Tries;
    const now: Row[] = [];
    const alone: Row[] = [];
    for (const row of rows) {
      const path = taskIn(row[0]);
      const task = taskOf(builder, path);
      const n = tries.of(task, await sourceOf(engine, path));
      if (n >= LIMITS.tries) entry.aside.add(task);
      else entry.aside.delete(task);
      (n ? alone : now).push(row);
      if (now.length >= this.#batchOf(entry, builder)) break;
    }
    const run = now.length ? now : alone.slice(0, 1);
    // with nothing beside it that could be blamed for it, or it for that
    if (entry.reads.alone || (!now.length && entry.reads.busy)) {
      entry.batchEnd = Date.now() + LIMITS.batchMs;
      await entry.reads.next(LIMITS.batchMs);
      return undefined;
    }
    await tries.run(
      "batch",
      run.map(([key]) => taskOf(builder, taskIn(key))),
    );
    return [builder, run];
  }

  /** The files read by now, of those queued: waits until there are enough to write, or for
   * `batchMs`, and not for the slow ones when nothing else is left to read. */
  async #readSome(
    entry: Entry,
    engine: BuildEngine,
    files: Row[],
    first: readonly Row[],
  ): Promise<Row[]> {
    const { reads } = entry;
    const tries = entry.tries as Tries;
    const rows = new Map([...first, ...files].map((row) => [taskIn(row[0]), row]));
    const changed = new Set(first.map(([key]) => taskIn(key)));
    /** Those that are gone: there is nothing to read. */
    const gone: Row[] = [];
    const wanted: Wanted[] = [];
    for (const [path, row] of rows) {
      const of = await sourceOf(engine, path);
      const task = taskOf(EXTRACT, path);
      if (!of) gone.push(row);
      else {
        const n = tries.of(task, of);
        if (n >= LIMITS.tries) entry.aside.add(task);
        else entry.aside.delete(task);
        wanted.push({ path, of, first: changed.has(path), tries: n });
      }
    }
    if (gone.length) return gone.slice(0, BATCH);
    reads.want(wanted);
    entry.batchEnd = Date.now() + LIMITS.batchMs;
    for (;;) {
      const ready = wanted.filter(({ path }) => reads.ended(path)).slice(0, BATCH);
      const late = Date.now() >= entry.batchEnd || this.#over(entry);
      const enough = reads.full || !reads.left || changed.size > 0 || late;
      if (ready.length && enough) return ready.map(({ path }) => rows.get(path) as Row);
      const away = reads.awaySince !== undefined && !reads.asking;
      if (late || !reads.left || away) return [];
      await reads.next(entry.batchEnd - Date.now());
    }
  }

  /** What reads the files of a place. */
  #reads(uri: string): Reads<Extracted> {
    const entry = () => this.#entries.get(uri);
    return new Reads({
      read: async (path) => {
        const read = await extractNow(this.#ws, uriPath(`${uri}/${path}`));
        if (read.unread === "busy") return "busy";
        const size = read.sections?.reduce((n, { markdown }) => n + markdown.length, 0) ?? 0;
        return { read, size };
      },
      away: async () => {
        const place = entry()?.place;
        return !!place && this.#isAway(place);
      },
      starting: async (paths) =>
        entry()?.tries?.run(
          "reads",
          paths.map((path) => taskOf(EXTRACT, path)),
        ),
      limits: () => ({ ...LIMITS, waiting: BATCH, size: PUT_MAX }),
    });
  }

  /** Queues every step for the files at or under `paths`. */
  async #runAgain(entry: Entry, engine: BuildEngine, paths: string[]): Promise<void> {
    const kv = entry.kv as HeldKV;
    kv.held = true;
    try {
      entry.reads.forget((path) => paths.some((p) => !p || under(path, p)));
      await entry.tries?.forget((task) => paths.some((p) => !p || under(pathOf(task), p)));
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

  /** Who waits already waits for a file that changes now only while it is still worked on as it
   * was, and not for a third change of it. */
  async #later(entry: Entry, changed: Set<string>): Promise<void> {
    const waiting = [...entry.waiters].filter((w) => w.synced);
    if (!waiting.length) return;
    const queued = await queuedOf(entry);
    for (const { steps, later } of waiting) {
      const wanted = steps && upstream(entry, steps);
      const busy = new Set(queued.flatMap(([b, path]) => (!wanted || wanted.has(b) ? [path] : [])));
      for (const path of changed)
        later.set(path, busy.has(path) ? (later.get(path) ?? 0) + 1 : LATER);
    }
  }

  #left = (entry: Entry) =>
    !!entry.stale ||
    entry.dirty === "all" ||
    entry.dirty.size > 0 ||
    [...entry.waiters].some((w) => !w.synced);

  /** Answers those whose steps have nothing left to do; what is queued, by builder. */
  async #settle(entry: Entry, engine: BuildEngine): Promise<Map<string, number>> {
    const queued = new Map(Object.entries((await engine.status()).queued));
    entry.queued = [...queued.values()].reduce((n, q) => n + q, 0);
    if (!queued.size) forgetFirst(entry, () => false);
    const tasks = [...entry.waiters].some((w) => w.later.size) ? await queuedOf(entry) : [];
    for (const w of [...entry.waiters]) {
      if (!w.synced) continue;
      const wanted = w.steps ? upstream(entry, w.steps) : undefined;
      const mine = (b: string) => !wanted || wanted.has(b);
      const left = w.later.size
        ? tasks.some(([b, path]) => mine(b) && (w.later.get(path) ?? 0) < LATER)
        : [...queued.keys()].some(mine);
      if (left) continue;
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
        defs.push({ ...def, run: (ctx) => this.#run(entry, def, ctx) });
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
        // of a step that is no more: one that is back runs on every file
        if (entry.stepOf.has(builder)) await engine.requeue(builder, task);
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
    const again = new Set(stale.map((d) => d.id));
    const waiting = new Set<string>();
    for await (const [row] of kv.scan(QUEUE)) waiting.add(taskOf(builderIn(row), taskIn(row)));
    entry.tries = await Tries.open(folder, !opened.has(key), async (task) =>
      waiting.has(task) ? sourceOf(engine, pathOf(task)) : undefined,
    );
    opened.add(key);
    // another version may read what ended this one
    await entry.tries.forget((task) => again.has(task.slice(0, -pathOf(task).length - 1)));
    entry.aside.clear();
    // and the files are read by the readers there are now
    entry.reads.forget();
    entry.defs = defs;
    entry.kv = kv;
    entry.engine = engine;
    return engine;
  }

  /** One task, when the thread is free for it. */
  async #run(entry: Entry, def: BuilderDef, ctx: TaskContext): Promise<void> {
    await breathe();
    if (def.id !== EXTRACT && entry.aside.has(taskOf(def.id, ctx.key)))
      throw new Error(`It ended the server ${LIMITS.tries} times: left out until the file changes`);
    await def.run(ctx);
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
    const ws = this.#ws;
    return {
      id: EXTRACT,
      version: "1",
      builders: ({ project }) => [
        {
          id: EXTRACT,
          inputs: [SOURCES],
          outputs: [CONTENT],
          async run(ctx) {
            const of = JSON.stringify(await ctx.get(SOURCES, ctx.key));
            const found =
              entry.reads.take(ctx.key, of) ??
              ({ read: await extractNow(ws, uriPath(`${project.uri}/${ctx.key}`)) } as const);
            if ("error" in found) throw found.error;
            const { read } = found;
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

/** Whether a builder's step says that it is slow: how many of its tasks run at once. */
const isSlow = (entry: Entry, builder: string) =>
  entry.batches.has(entry.stepOf.get(builder) as string);

/** The tasks queued: their builder, and their file. */
async function queuedOf(entry: Entry): Promise<[builder: string, path: string][]> {
  const tasks: [string, string][] = [];
  for await (const [key] of (entry.kv as HeldKV).scan(QUEUE))
    tasks.push([builderIn(key), taskIn(key)]);
  return tasks;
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
  const slow = (builder: string) => isSlow(entry, builder);
  const [builder] =
    tasks.find(([b]) => b !== EXTRACT && !slow(b)) ??
    tasks.find(([b]) => b === EXTRACT) ??
    tasks.find(([b]) => b === turn) ??
    [];
  if (builder === undefined) return undefined;
  return [builder, tasks.filter(([b]) => b === builder).map(([, row]) => row)];
}

/** A row of an engine's queue: its key is "q", rank, builder, task (webrun-builder's keys, which it
 * reads out as counts only), in the order they run. */
type Row = [key: string, value: string];
/** The tasks to run now, and their builder. */
type Turn = [builder: string, rows: Row[]];
const builderIn = (key: string) => key.split("\u0001")[2] ?? "";
const taskIn = (key: string) => key.split("\u0001")[3] ?? "";
/** A builder's task on a file, as `Tries` names it. */
const taskOf = (builder: string, path: string) => `${builder}\u0001${path}`;
const pathOf = (task: string) => task.slice(task.indexOf("\u0001") + 1);
/** What the engine knows of a file, to see whether it changed; "": it is gone, or none. */
const sourceOf = async (engine: BuildEngine, path: string) =>
  JSON.stringify((await engine.get(SOURCES, path)) ?? "").replace(/^""$/, "");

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
