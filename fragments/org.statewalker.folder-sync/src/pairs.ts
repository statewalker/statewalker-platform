// The runtime's half of the synchronization: one `FolderSync` (engine.ts) per pair of folders.
//
//   when          a file of either folder changed (`ProjectChanges`, once the changes rest), a look
//                 is due (every so often, both folders whole), a person asked, or a run was cut
//   who starts it the server part's alarm, which outlives this runtime's sleep: it asks `work`
//   how long      a slice at a time (`SLICE`), then the alarm again, so that a long run holds no
//                 call open and goes on where it was after a restart
//
// What a synchronization writes is the runtime's own work: the pair was made by someone who may
// change both folders. A file fewer people may read than its copy is left out.

import {
  Access,
  childUri,
  Settings,
  type Workspace,
  pathIn as withinUri,
} from "@statewalker/core.sdk";
import { FileInfoChanged, ProjectChanges } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { tryReadText, writeText } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { type FilesRpc, newFilesRpcClient } from "@statewalker/webrun-files-rpc";
import {
  ID,
  type Looked,
  type Pair,
  type PairInfo,
  type PairSide,
  PairStore,
  type PairStoreApi,
  PairsChanged,
  ShowPairs,
} from "./api.js";
import { type FolderSync, openSync, type PendingFile, SIDES, type Side } from "./engine.js";
import { filesOf, pathIn, placeOf, sideOf, titleOf, uriOf } from "./places.js";
import { type Say, TEXTS, type TextKey } from "./texts.js";

/** The settings' keys and defaults. */
export const EVERY = { key: "every", default: "15" } as const;
export const NOTIFY = "notify";

/** How long changes rest before their files are looked at, and how long that may be put off (ms). */
export const TIMES = { rest: 700, atMost: 5000, slice: 10_000, tell: 300 };
/** Which storages a pair's state is about. */
const PLACES = "/places.json";
/** An own write is heard as a change within this time (ms). */
const ECHO = 5000;
const MINUTE = 60_000;
/** The longest a changed setting waits to be read (ms). */
const HOUR = 60 * MINUTE;

const failure = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The texts in the workspace's language. */
export async function sayIn(ws: Workspace): Promise<Say> {
  const t = ws.registry.has(L10n.id) ? await ws.require(L10n).translator(ID) : undefined;
  return (key: TextKey, vars = {}) =>
    t
      ? t(key, TEXTS[key], vars)
      : TEXTS[key].replace(/\{(\w+)\}/g, (whole, name) => String(vars[name] ?? whole));
}

/** What is known of a pair while this runtime is awake. */
interface Live {
  sync?: Promise<FolderSync>;
  /** The storages `sync` is over: a mount can be changed, or replaced, under the same name. */
  places: string;
  /** What it does now. */
  step?: Promise<unknown>;
  /** Paths told changed and not looked at yet, and since when, and until when they rest. */
  touched: Record<Side, Set<string>>;
  since: number;
  rests: number;
  /** A person asked for a look. */
  asked: boolean;
  /** Not worked on since this runtime woke: a run may have been cut. */
  fresh: boolean;
  phase?: "looking" | "syncing";
  done: number;
  total: number;
  /** Failures in a row, and when what they left is tried again. */
  failures: number;
  retry: number;
  /** What it wrote, with when: heard again as a change. */
  own: Map<string, number>;
  /** The files that were the same, when no run was under way. */
  files: number;
}

/** What `sync.pending` and `sync.failed` say of a pair, in the paths of its folders. */
export interface PairStatus {
  pair: Pair;
  uris: Record<Side, string | undefined>;
  info: PairInfo;
  pending: PendingFile[];
}

export class Pairs {
  #ws: Workspace;
  #live = new Map<string, Live>();
  #stored: Promise<Map<string, { pair: Pair; looked?: Looked }>> | undefined;
  #working: Promise<number | null> | undefined;
  #stopped = false;
  #tells: ReturnType<typeof setTimeout> | undefined;
  /** The files to ask about again. */
  #news = new Set<string>();
  /** The work of the workspace this one replaced: two never synchronize one pair at once. */
  #before: Promise<unknown>;

  constructor(ws: Workspace, before: Promise<unknown> = Promise.resolve()) {
    this.#ws = ws;
    this.#before = before;
  }

  #store = (): PairStoreApi => this.#ws.requireFor(PairStore, undefined);

  // ---- the pairs ----

  #all(): Promise<Map<string, { pair: Pair; looked?: Looked }>> {
    this.#stored ??= this.#store()
      .list()
      .then((all) => new Map(all.map((x) => [x.pair.id, x])))
      .catch((e) => {
        this.#stored = undefined;
        throw e;
      });
    return this.#stored;
  }
  async list(): Promise<Pair[]> {
    return [...(await this.#all()).values()].map(({ pair }) => pair);
  }
  async get(id: string): Promise<Pair | undefined> {
    return (await this.#all()).get(id)?.pair;
  }

  uris = (pair: Pair): Record<Side, string | undefined> => ({
    a: uriOf(this.#ws, pair.a),
    b: uriOf(this.#ws, pair.b),
  });

  /** The pairs whose folders hold `uri`, with the side and the path there. */
  async at(uri: string): Promise<{ pair: Pair; side: Side; path: string }[]> {
    const pairs = await this.list();
    if (!pairs.length) return [];
    let named: PairSide;
    try {
      named = sideOf(this.#ws, uri);
    } catch {
      return [];
    }
    return pairs.flatMap((pair) =>
      SIDES.flatMap((side) => {
        const path =
          pair[side].mount === named.mount ? pathIn(pair[side].path, named.path) : undefined;
        return path === undefined ? [] : [{ pair, side, path }];
      }),
    );
  }

  async add(a: PairSide, b: PairSide): Promise<Pair> {
    const pair = { id: crypto.randomUUID().slice(0, 8), a, b };
    await this.#store().add(pair);
    (await this.#all()).set(pair.id, { pair });
    this.#tell(pair, true);
    await this.#watch();
    await this.#store().wake(0);
    return pair;
  }

  async remove(pair: Pair): Promise<void> {
    (await this.#all()).delete(pair.id);
    this.#live.delete(pair.id);
    // a step under way ends first: it would write what is dropped
    await this.#working?.catch(() => {});
    await this.#store().remove(pair.id);
    this.#tell(pair, true);
    await this.#watch();
  }

  /** Looks at the whole pair now. */
  async look(pair: Pair): Promise<void> {
    const live = this.#of(pair);
    live.asked = true;
    live.retry = 0;
    this.#tell(pair);
    await this.#store().wake(0);
  }

  async keep(pair: Pair, path: string, side: Side): Promise<void> {
    await (await this.sync(pair)).keep(path, side);
    this.#of(pair).fresh = true;
    await this.#store().wake(0);
  }

  async settle(pair: Pair, choice: "delete" | "restore"): Promise<number> {
    const files = await (await this.sync(pair)).settleHeld(choice);
    this.#of(pair).fresh = true;
    await this.#store().wake(0);
    return files;
  }

  // ---- one pair ----

  #of(pair: Pair): Live {
    const kept = this.#live.get(pair.id);
    if (kept) return kept;
    const live: Live = {
      places: "",
      touched: { a: new Set(), b: new Set() },
      since: 0,
      rests: 0,
      asked: false,
      fresh: true,
      done: 0,
      total: 0,
      failures: 0,
      retry: 0,
      own: new Map(),
      files: 0,
    };
    this.#live.set(pair.id, live);
    return live;
  }

  #places = (pair: Pair) => JSON.stringify(SIDES.map((side) => placeOf(this.#ws, pair[side])));

  /** The pair's synchronization, over the state it kept. */
  sync(pair: Pair): Promise<FolderSync> {
    const live = this.#of(pair);
    const places = this.#places(pair);
    if (live.places !== places) live.sync = undefined;
    live.places = places;
    live.sync ??= Promise.allSettled([this.#before, live.step])
      .then(() => this.#open(pair, live))
      .catch((e) => {
        if (live.places === places) live.sync = undefined;
        throw e;
      });
    return live.sync;
  }

  async #open(pair: Pair, live: Live): Promise<FolderSync> {
    const [ws, store] = [this.#ws, this.#store()];
    const files = (side: Side) => {
      const at = filesOf(ws, pair[side]);
      if (!at) throw new Error(`The storage "${pair[side].mount}" is not mounted`);
      return at;
    };
    const rpc = new Proxy({} as FilesRpc, {
      get:
        (_, method) =>
        (...args: unknown[]) =>
          store.rpc(String(method), args),
    });
    const access = ws.registry.has(Access.id) ? ws.require(Access) : undefined;
    // What is known holds for these storages: with another one mounted under the same name, its files
    // would pass for changes, and be copied over the other folder's. All is then compared anew.
    const state = new CompositeFilesApi(newFilesRpcClient({ rpc }), `/${pair.id}`);
    const { places } = live;
    if ((await tryReadText(state, PLACES)) !== places) {
      await state.remove("/state");
      await writeText(state, PLACES, places);
    }
    return openSync({
      a: files("a"),
      b: files("b"),
      state,
      // a copy never shows a file to more people than may read it
      ignore: (path) => {
        const [x, y] = [uriOf(ws, pair.a, path), uriOf(ws, pair.b, path)];
        if (!x || !y) throw new Error("Its storage is not mounted");
        return !!access?.covers && !(access.covers(x, y) && access.covers(y, x));
      },
      onWrite: (side, path) => {
        const uri = uriOf(ws, pair[side], path);
        if (!uri) return;
        live.own.set(uri, Date.now());
        ws.changed(uri);
      },
    });
  }

  async status(pair: Pair): Promise<PairStatus> {
    const live = this.#of(pair);
    const looked = (await this.#all()).get(pair.id)?.looked;
    const uris = this.uris(pair);
    let error = looked?.error;
    let known: Pick<PairInfo, "files" | "conflicts" | "deleted" | "failed" | "leftOut"> = {
      files: 0,
      conflicts: [],
      deleted: 0,
      failed: [],
      leftOut: 0,
    };
    let pending: PendingFile[] = [];
    try {
      const sync = await this.sync(pair);
      const [files, waiting, failed] = await Promise.all([
        live.phase ? live.files : sync.count(),
        sync.pending(),
        sync.failed(),
      ]);
      pending = waiting;
      live.files = files;
      known = {
        files,
        conflicts: pending.filter((p) => p.state !== "held").map((p) => p.path),
        deleted: pending.filter((p) => p.state === "held").length,
        failed,
        leftOut: sync.leftOut.size,
      };
    } catch (e) {
      error ??= failure(e);
    }
    return {
      pair,
      uris,
      pending,
      info: {
        id: pair.id,
        a: uris.a ?? `resource://${pair.a.mount}`,
        b: uris.b ?? `resource://${pair.b.mount}`,
        state:
          live.phase ??
          (error || known.failed.length
            ? "error"
            : pending.length
              ? "attention"
              : looked
                ? "synced"
                : "waiting"),
        done: live.phase ? live.done : 0,
        total: live.phase ? live.total : 0,
        ...(looked?.at && { at: looked.at }),
        ...known,
        ...(error && { error }),
      },
    };
  }

  // ---- the work ----

  async #setting(key: string, fallback: string): Promise<string> {
    const ws = this.#ws;
    const value = ws.registry.has(Settings.id)
      ? await ws.require(Settings).get(`${ID}/${key}`)
      : undefined;
    return typeof value === "string" ? value : fallback;
  }

  /** When a pair is to be worked on next. */
  #due(live: Live, looked: Looked | undefined, every: number): number {
    if (live.asked || live.fresh) return live.retry;
    const look = (looked?.at ?? 0) + every;
    return live.touched.a.size || live.touched.b.size ? Math.min(look, live.rests) : look;
  }

  /** Works for a slice on what is due. Answers in how many ms to go on; null when nothing is to
   * be done, ever. */
  work(): Promise<number | null> {
    this.#working ??= this.#work().finally(() => {
      this.#working = undefined;
    });
    return this.#working;
  }

  async #work(): Promise<number | null> {
    await this.#before.catch(() => {});
    const end = Date.now() + TIMES.slice;
    const every = Number(await this.#setting(EVERY.key, EVERY.default)) * MINUTE;
    const dues = async () =>
      [...(await this.#all()).values()]
        .map(({ pair, looked }) => ({ pair, due: this.#due(this.#of(pair), looked, every) }))
        .sort((x, y) => x.due - y.due);
    for (const { pair, due } of await dues())
      if (!this.#stopped && due <= Date.now() && Date.now() < end)
        await this.#run(pair, end, every);
    if (this.#stopped) return 0;
    const [next] = await dues();
    return next ? Math.min(HOUR, Math.max(0, next.due - Date.now())) : null;
  }

  async #run(pair: Pair, end: number, every: number): Promise<void> {
    const live = this.#of(pair);
    const looked = (await this.#all()).get(pair.id)?.looked;
    const whole = live.asked || (looked?.at ?? 0) + every <= Date.now();
    const touched = live.touched;
    let left = 0;
    try {
      const sync = await this.sync(pair);
      const { places } = live;
      left = await sync.left();
      live.asked = false;
      live.touched = { a: new Set(), b: new Set() };
      live.since = 0;
      if (whole) {
        live.phase = "looking";
        live.done = live.total = 0;
        this.#tell(pair);
        live.step = sync.look();
        left = (await live.step) as number;
      } else
        for (const side of SIDES)
          if (touched[side].size) {
            live.step = sync.touch(side, touched[side]);
            left = (await live.step) as number;
          }
      if (live.phase !== "syncing") live.done = 0;
      live.phase = "syncing";
      live.total = live.done + left;
      // (until this runtime, or the pair, goes)
      while (left && !this.#stopped && this.#live.get(pair.id) === live) {
        if (this.#places(pair) !== places) throw new Error("Its storage was changed");
        this.#tell(pair);
        const stepped = sync.step();
        live.step = stepped;
        const step = await stepped;
        left = step.left;
        live.done += step.done;
        live.total = Math.max(live.total, live.done + left);
        if (left && Date.now() > end) {
          live.fresh = true; // goes on in the next slice
          if (whole) await this.#looked(pair, { at: Date.now() });
          return;
        }
      }
      live.fresh = false;
      live.failures = live.retry = 0;
      live.phase = undefined;
      if (whole || looked?.error)
        await this.#looked(pair, { at: whole ? Date.now() : (looked?.at ?? 0) });
      await this.#notice(pair);
    } catch (e) {
      // the paths stay to be looked at, in a whole look as soon as the storages answer
      if (this.#live.get(pair.id) !== live) return;
      live.phase = undefined;
      live.asked = true;
      live.fresh = false;
      live.retry = Date.now() + Math.min(every, MINUTE * 2 ** Math.min(live.failures++, 10));
      await this.#looked(pair, { at: looked?.at ?? 0, error: failure(e) });
      await this.#notice(pair, failure(e));
    }
    this.#tell(pair, true);
  }

  async #looked(pair: Pair, looked: Looked): Promise<void> {
    const kept = (await this.#all()).get(pair.id);
    if (!kept) return;
    const { told } = kept.looked ?? {};
    kept.looked = { ...(told !== undefined && { told }), ...looked };
    await this.#store().looked(pair.id, kept.looked);
  }

  /** Tells whoever sees both folders what waits for them, once. */
  async #notice(pair: Pair, error?: string): Promise<void> {
    const ws = this.#ws;
    const { info, uris } = await this.status(pair);
    const failed = info.failed.map(({ path }) => path);
    const what = error ?? JSON.stringify([info.deleted, info.conflicts, failed]).slice(0, 1000);
    const looked = (await this.#all()).get(pair.id)?.looked;
    if (!looked || looked.told === what) return;
    // the first time that all is the same is news too: nobody saw the files being copied
    const first = looked.told === undefined;
    await this.#looked(pair, { ...looked, told: what });
    const say = await sayIn(ws);
    const names = { a: titleOf(ws, pair.a), b: titleOf(ws, pair.b) };
    const text = error
      ? say("notice.error", { ...names, error })
      : info.deleted
        ? say("notice.deleted", { ...names, count: info.deleted })
        : info.conflicts.length
          ? say("notice.conflicts", { ...names, count: info.conflicts.length })
          : info.failed.length
            ? say("notice.failed", { ...names, count: info.failed.length })
            : first
              ? say("notice.same", { ...names, count: info.files })
              : undefined;
    if (!text || !ws.registry.has(Workbench.id)) return;
    ws.require(Workbench).notify(
      !error && !info.deleted && !info.conflicts.length && !info.failed.length
        ? "success"
        : "warning",
      ({ sees }) => (SIDES.every((s) => !uris[s] || sees(uris[s])) ? text : undefined),
      {
        setting: `${ID}/${NOTIFY}`,
        actions: [{ label: say("notice.show"), command: ShowPairs.id }],
      },
    );
  }

  /** What shows the pair asks again, a few times a second at most. */
  #tell(pair: Pair, files = false): void {
    for (const uri of Object.values(this.uris(pair))) if (uri) this.#news.add(uri);
    if (files) this.#news.add(pair.id);
    this.#tells ??= setTimeout(() => {
      this.#tells = undefined;
      void this.#publish().catch((e) => console.error(`${ID}: a change was not told:`, e));
    }, TIMES.tell);
  }
  /** The files marked when a pair was last told of. */
  #marked = new Map<string, string[]>();
  async #publish(): Promise<void> {
    if (this.#stopped) return;
    const news = [...this.#news];
    this.#news.clear();
    const uris = news.filter((x) => x.includes("://"));
    for (const id of news.filter((x) => !x.includes("://"))) {
      uris.push(...(this.#marked.get(id) ?? []));
      this.#marked.delete(id);
      const pair = await this.get(id);
      if (!pair) continue;
      const { pending, info, uris: at } = await this.status(pair);
      const marked = [...pending, ...info.failed].flatMap(({ path }) =>
        SIDES.flatMap((s) => (at[s] ? [childUri(at[s], path)] : [])),
      );
      this.#marked.set(id, marked);
      uris.push(...marked);
    }
    this.#ws.publish(FileInfoChanged, { uris: [...new Set(uris)] });
    this.#ws.publish(PairsChanged, {});
  }

  // ---- the changes ----

  /** Hears the changes of both folders of every pair; answers what stops it. */
  follow(): () => void {
    const ws = this.#ws;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const heard = async (uris: readonly string[]) => {
      let soon = false;
      for (const uri of uris)
        for (const pair of await this.list()) {
          const live = this.#of(pair);
          for (const side of SIDES) {
            const folder = this.uris(pair)[side];
            if (!folder) continue;
            // (a folder above it was moved, removed or mounted: all of it)
            const path =
              withinUri(folder, uri) ?? (withinUri(uri, folder) !== undefined ? "" : undefined);
            if (path === undefined) continue;
            const own = live.own.get(uri);
            live.own.delete(uri);
            if (own !== undefined && Date.now() - own < ECHO) continue;
            const now = Date.now();
            live.touched[side].add(path);
            live.since ||= now;
            live.rests = Math.min(now + TIMES.rest, live.since + TIMES.atMost);
            soon = true;
          }
        }
      if (!soon || this.#stopped) return;
      timer ??= setTimeout(() => {
        timer = undefined;
        this.#store()
          .wake(0)
          .catch((e) => console.error(`${ID}: a change was not followed:`, e));
      }, TIMES.rest);
    };
    const off = ws.require(ProjectChanges).subscribe(({ uris }) => {
      void heard(uris).catch((e) => console.error(`${ID}: a change was not followed:`, e));
    });
    void (async () => {
      if (!(await this.list()).length) return;
      await this.#watch();
      // a run that was cut, and the look that came due while nobody was here
      await this.#store().wake(0);
    })().catch((e) => console.error(`${ID}: the pairs were not read:`, e));
    return () => {
      this.#stopped = true;
      off();
      clearTimeout(timer);
      clearTimeout(this.#tells);
      for (const watch of this.#watches.values()) void watch.then((w) => w?.close());
      void this.ending
        .catch(() => {})
        .then(() => {
          if (all.get(ws.id) === this) all.delete(ws.id);
        });
    };
  }

  /** What is under way: the workspace that replaces this one waits for it. */
  get ending(): Promise<unknown> {
    return this.#working ?? this.#before;
  }

  /** The storages kept open for changes made outside, where the host has a watcher: a scan of
   * a whole storage every few seconds costs too much for one kept paired all day (the periodic
   * look finds those). */
  #watches = new Map<string, Promise<{ close(): void } | undefined>>();
  async #watch(): Promise<void> {
    const ws = this.#ws;
    const wanted = new Set<string>();
    for (const pair of await this.list()) for (const s of SIDES) wanted.add(pair[s].mount);
    for (const [mount, watch] of this.#watches)
      if (!wanted.has(mount)) {
        this.#watches.delete(mount);
        void watch.then((w) => w?.close());
      }
    for (const mount of wanted) {
      const root = uriOf(ws, { mount, path: "" });
      if (!root || this.#watches.has(mount)) continue;
      const watch = ws
        .require(ProjectChanges)
        .open(root)
        .then((w) => {
          if (w.watching === "watcher") return w;
          w.close();
          return undefined;
        })
        // out of reach now: the look says so
        .catch(() => undefined);
      this.#watches.set(mount, watch);
    }
  }
}

/** The pairs of each app runtime, by its id: the alarm's call names only that. */
const all = new Map<string, Pairs>();
const byWorkspace = new WeakMap<Workspace, Pairs>();
export function pairsOf(ws: Workspace): Pairs {
  const own = byWorkspace.get(ws);
  if (own) return own;
  const pairs = new Pairs(ws, all.get(ws.id)?.ending);
  byWorkspace.set(ws, pairs);
  all.set(ws.id, pairs);
  return pairs;
}

/** The alarm's call: works on the runtime's pairs. */
export const answer = async (op: string, [runtime]: unknown[]): Promise<number | null> => {
  const pairs = op === "work" ? all.get(String(runtime)) : undefined;
  if (!pairs) throw new Error(`Nothing answers "${op}" here`);
  return pairs.work();
};
