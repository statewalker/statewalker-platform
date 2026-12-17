// The FSM process engine of one app runtime, in the fragment's instance (statewalker-root#785, ADR
// fsm-process-engine-as-fragment point 2): `@statewalker/fsm.process` hosted as its engine object
// hosts it (`EngineObject`, tenant = the app runtime), over what the instance has:
//
//   run store   the instance's storage: a `sqlite` FilesApi of its own Durable Object (`ctx.files`)
//   clock       the instance's alarm (`ctx.alarm`, `alarmClock`): a sleeping run's timer wakes its
//               instance, evicted or not, whose server method `alarm` fires it
//   lock        the instance itself (`durableObjectRunLock`): one engine per instance advances a run
//   loader      the fragment's built library (library/), its modules imported with the Worker, so no
//               host needs eval; a bundle published later loads through `import()` where it can
//
// Who may do what (point 5): the engine owns no users or roles; the policy grants by the caller's
// level on the app runtime, which each call names (`Principal`).

import type { Kv, Principal, ServerContext } from "@statewalker/core.kernel";
import {
  type AccessPolicy,
  type Act,
  type Actor,
  type ActorApi,
  bindActor,
  bundleFiles,
  createEngine,
  createHistory,
  createStateViews,
  type DebuggerShared,
  type Engine,
  type EngineApi,
  filesProcessLibrary,
  filesRunStore,
  type History,
  hostEngine,
  importLoader,
  type LoadedProcess,
  loadBundle,
  localTriggers,
  type ProcessLoader,
  type ProcessModule,
  type RunFiles,
  readBundleFiles,
  requestSurfaces,
  webrunVcs,
} from "@statewalker/fsm.process";
import { alarmClock, durableObjectRunLock } from "@statewalker/fsm.process/durable-object";
import { ID } from "./api.js";
import { BUNDLES, MODULES } from "./library/index.js";
import type { ModuleExports } from "./library/types.js";

export type { Actor };

export type Level = "read" | "write" | "admin";

/** The host's own actor: it publishes the library and resumes the runs. */
export const HOST: Actor = { kind: "service", id: ID };

/** The person a principal acts as. */
export const actorOf = (who: Principal): Actor => ({ kind: "person", id: who.user });

/**
 * What a level grants (ADR point 5): read reads; write also starts, answers and cancels its own
 * runs; admin does everything. No level, nothing. `owner` is the run's owner, when the act is on
 * a run.
 */
export function grants(level: Level | undefined, act: Act, actor: string, owner?: string): boolean {
  if (!level) return false;
  if (level === "admin") return true;
  if (act === "run.read") return true;
  if (level === "read") return false;
  if (act === "process.start" || act.startsWith("process.start:")) return true;
  if (act === "run.answer") return true;
  if (act === "run.cancel") return owner === actor;
  return false;
}

/** Every parameter of the library's processes: the Start form's drafts (views.ts). A view type
 * declares its fields once, so a published process's new parameters need fields per view (#200). */
export const PARAMETERS = [
  ...new Set(BUNDLES.flatMap((b) => Object.keys(b.manifest.parameters?.properties ?? {}))),
];

/** A process module as the engine runs it (as `importLoader` turns a module into one). */
const processModule = (m: ModuleExports): ProcessModule => ({
  triggers: localTriggers((m.triggers ?? {}) as never),
  handlers: (m.handlers ?? {}) as ProcessModule["handlers"],
  exits: (m.exits ?? {}) as ProcessModule["exits"],
  cleanups: (m.cleanups ?? {}) as ProcessModule["cleanups"],
  scripted: m.scripted ?? {},
  ...(m.migrations ? { migrations: m.migrations as ProcessModule["migrations"] } : {}),
});

/** The library's bundles with their modules; any other hash through `fallback`. */
function libraryLoader(fallback: ProcessLoader): ProcessLoader {
  const loaded = new Map<string, Promise<LoadedProcess>>();
  return {
    load(hash) {
      const module = MODULES[hash];
      const bundle = BUNDLES.find((b) => b.manifest.hash === hash);
      if (!module || !bundle) return fallback.load(hash);
      let found = loaded.get(hash);
      if (!found) {
        found = loadBundle(bundleFiles(bundle), { hash }).then((checked) => ({
          bundle: checked,
          module: processModule(module),
        }));
        loaded.set(hash, found);
      }
      return found;
    },
  };
}

export interface EngineHost {
  api: EngineApi;
  /** The engine itself: its uploads (`uploadFile`). */
  engine: Engine;
  /** The runs' history: an instance's files as one archive (`openArchive`). */
  history: History;
  /** The engine API as this principal, their level granted for the call. */
  as(who: Principal): ActorApi;
  /** Resolves once `run` rests (it ended, or waits for a person, a timer or its data) and its
   * history is written (at most 10 s): what an act on it changed is there to read. */
  settle(run: string): Promise<void>;
  /** The alarm came: the due timers fire. */
  wake(): Promise<void>;
  /** The id of the next run (`r0001`, …). */
  nextRun(): string;
  /** The debuggers of this engine (#786): each member's Debug session per target, while the
   * instance is awake (a new instance attaches new ones). */
  debuggers: Map<string, DebuggerState>;
}

/** One member's debugger of one target: its Debug session (a run's), what its panels share, and
 * the charts read. */
export type DebuggerState = {
  session?: string;
  shared: DebuggerShared;
  charts: Map<string, unknown>;
};

const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The engines, one per awake instance (its kv: a new instance has a new one). */
const hosts = new WeakMap<Kv, Promise<EngineHost>>();

/** This instance's engine, made at its first call (it publishes the library and resumes the runs
 * left running, their due timers firing). */
export function engineOf(ctx: ServerContext): Promise<EngineHost> {
  let host = hosts.get(ctx.kv);
  if (!host) {
    host = makeHost(ctx);
    host.catch(() => hosts.delete(ctx.kv));
    hosts.set(ctx.kv, host);
  }
  return host;
}

async function makeHost(ctx: ServerContext): Promise<EngineHost> {
  const { kv } = ctx;
  const files = (await ctx.files({
    backend: "sqlite",
    root: "fsm-process",
  })) as unknown as RunFiles;
  const store = filesRunStore(files);
  const clock = alarmClock({
    setAlarm: async (at) => ctx.alarm.set(typeof at === "number" ? at : at.getTime()),
    deleteAlarm: async () => ctx.alarm.delete(),
  });
  const history = createHistory(store, { vcs: webrunVcs({ reflog: false }) });
  const views = createStateViews({ surfaces: requestSurfaces });
  const loader = libraryLoader(importLoader((hash) => readBundleFiles(files, hash)));
  const levels = new Map<string, Level>();
  let api: EngineApi | undefined;
  const ownerOf = async (run: string) => (await api?.run(HOST, run))?.owner;
  const policy: AccessPolicy = {
    async can(actor, act, target) {
      if (actor.kind === HOST.kind && actor.id === HOST.id) return true;
      if (actor.kind !== "person") return false;
      const owner = act === "run.cancel" && target.run ? await ownerOf(target.run) : undefined;
      return grants(levels.get(actor.id), act, actor.id, owner?.id);
    },
    hasRole: () => false,
  };
  const engine = createEngine({
    runStore: store,
    clock,
    loader,
    policy,
    extensions: [history.extension, views.extension],
  });
  const hosted = await hostEngine({
    engine,
    history,
    library: { ...filesProcessLibrary(files), loader },
    // the instance's own lock: an engine made over the same storage after an eviction takes over
    lock: durableObjectRunLock(kv),
    actor: HOST,
    bundles: Promise.resolve(BUNDLES),
  });
  api = hosted.api;
  // a run rests when it ended, or nothing is at work on it and it waits: for a person, a timer,
  // its data, or (paused by a debugger) with a proposal held
  const rests = (run: string) => {
    const handle = engine.handle(run);
    if (!handle) return true;
    if (engine.working(run).length > 0) return false;
    return handle.control.held.length > 0 || (engine.rests(run) && !engine.isBusy(run));
  };
  const settle = async (run: string) => {
    const end = Date.now() + 10_000;
    while (Date.now() < end && !rests(run)) await tick(5);
    await history.settled(run).catch(() => {
      // a run this engine does not advance
    });
  };
  return {
    api: hosted.api,
    engine,
    history,
    as(who) {
      levels.set(who.user, who.level as Level);
      return bindActor(hosted.api, actorOf(who));
    },
    settle,
    async wake() {
      clock.fire();
      for (const { run, live } of await hosted.api.runs(HOST)) if (live) await settle(run);
    },
    debuggers: new Map(),
    nextRun() {
      const seq = (kv.get<number>("seq") ?? 0) + 1;
      kv.put("seq", seq);
      return `r${String(seq).padStart(4, "0")}`;
    },
  };
}
