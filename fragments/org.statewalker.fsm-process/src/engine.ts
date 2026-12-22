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

import { instancesOf, type Principal } from "@statewalker/core.kernel";
import {
  type AccessPolicy,
  type Act,
  type Actor,
  type ActorApi,
  bindActor,
  bundleFiles,
  createAgents,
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
  type LoadedProcess,
  loadBundle,
  localTriggers,
  type ProcessLoader,
  type ProcessModule,
  type RunFiles,
  type RunLock,
  readBundleFiles,
  recordedAdapter,
  recordedCalls,
  requestSurfaces,
  scriptedAdapter,
  webrunVcs,
} from "@statewalker/fsm.process";
import { alarmClock, durableObjectRunLock } from "@statewalker/fsm.process/durable-object";
import { defaultAdapter, modelAdapter } from "./agents.js";
import { ID } from "./api.js";
import { LIBRARIES } from "./library/index.js";
import type { ModuleExports } from "./library/types.js";
import { instanceFiles, instanceLoader } from "./ports.js";
import type { RunMethods } from "./runs.js";
import type { FsmContext } from "./stored.js";

export type { Actor };

export type Level = "read" | "write" | "admin";

/** The host's own actor: it publishes the library and resumes the runs. */
export const HOST: Actor = { kind: "service", id: ID };

/** The person a principal acts as. */
export const actorOf = (who: Principal): Actor => ({ kind: "person", id: who.user });

/**
 * What a level grants (ADR point 5): read reads; write also starts, answers the requests addressed
 * to it and cancels its own runs; admin does everything. No level, nothing. `owner` is the run's
 * owner, when the act is on a run: a run's requests are addressed to its owner (#788), so only
 * they, or an admin, answer them.
 */
export function grants(level: Level | undefined, act: Act, actor: string, owner?: string): boolean {
  if (!level) return false;
  if (level === "admin") return true;
  if (act === "run.read") return true;
  if (level === "read") return false;
  if (act === "process.start" || act.startsWith("process.start:")) return true;
  if (act === "run.answer") return owner === actor;
  if (act === "run.cancel") return owner === actor;
  return false;
}

/** Whom a run's requests are addressed to: its owner. Only they, or an admin, see and answer
 * them (#788); an agent acts as its user, never as more. */
export const addressedTo = (who: { user: string; level: string }, owner: string) =>
  who.level === "admin" || who.user === owner;

/** The library sets an app runtime runs one of (the fragment's setting `library`). */
export type LibrarySet = keyof typeof LIBRARIES;
export const isLibrarySet = (name: string): name is LibrarySet => Object.hasOwn(LIBRARIES, name);

/** Every parameter of every set's processes: the Start form's drafts (views.ts). A view type
 * declares its fields once, so a published process's new parameters need fields per view (#200). */
export const PARAMETERS = [
  ...new Set(
    Object.values(LIBRARIES).flatMap(({ BUNDLES }) =>
      BUNDLES.flatMap((b) => Object.keys(b.manifest.parameters?.properties ?? {})),
    ),
  ),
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

/** The set's bundles with their modules; any other hash through `fallback`. */
function libraryLoader(set: LibrarySet, fallback: ProcessLoader): ProcessLoader {
  const { BUNDLES, MODULES } = LIBRARIES[set];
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
  /** The runs' history: an instance's files as one archive (`openArchive`), alternatives. */
  history: History;
  /** The instance's run store: its runs, bundles, run index and debug store. */
  files: RunFiles;
  /** The engine API as this principal, their level granted for the call. */
  as(who: Principal): ActorApi;
  /** The principal an actor of `as` or `actor` was bound for; null for the host's own actor
   * (`HOST`), undefined for an actor no call bound. */
  principal(actor: Actor): Principal | null | undefined;
  /** This principal as an actor for one call, its level granted to it alone (#336): what the
   * engine's own calls that take an actor (an upload, an archive) are given. */
  actor(who: Principal): Actor;
  /** Resolves once `run` rests (it ended, or waits for a person, a timer or its data) and its
   * history is written (at most 10 s): what an act on it changed is there to read. */
  settle(run: string): Promise<void>;
  /** The alarm came: the due timers fire. Resolves the runs that moved meanwhile (ended, or
   * stepped on): an alarm that only woke the engine moved none (statewalker-platform#554). */
  wake(): Promise<string[]>;
  /** The id of the next run (`r0001`, …), never one of `held`. */
  nextRun(): string;
  /** The runs this instance's own store holds (an imported run and its scenarios, a run started
   * before runs had instances of their own): a new run never takes their ids
   * (statewalker-root#793). */
  held: Set<string>;
  /** The library set it runs. */
  library: LibrarySet;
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

/** The engines, one per awake instance (its stored state: a new instance has a new one). */
const hosts = new WeakMap<object, Promise<EngineHost>>();

/** Makes the instance run `set` (its app runtime's `library` setting): kept in its stored state; an engine
 * of another set already made is dropped, and the next call makes one of this set. Refused while
 * runs are live in that engine. */
export async function useLibrary(ctx: FsmContext, set: string) {
  if (!isLibrarySet(set)) throw new RangeError(`No library ${set}`);
  if ((ctx.state.get("library") ?? "apps") === set) return;
  // an engine with live runs holds their leases: it is never dropped (its runs would stand still)
  const host = await hosts.get(ctx.state)?.catch(() => undefined);
  if (host && (await host.api.runs(HOST)).some((r) => r.live))
    throw new Error(`Runs are live in this instance: it keeps its library set`);
  ctx.state.put("library", set);
  hosts.delete(ctx.state);
}

/** This instance's engine, made at its first call (it publishes the library and resumes the runs
 * left running, their due timers firing). */
export function engineOf(ctx: FsmContext): Promise<EngineHost> {
  let host = hosts.get(ctx.state);
  if (!host) {
    host = makeHost(ctx);
    host.catch(() => hosts.delete(ctx.state));
    hosts.set(ctx.state, host);
  }
  return host;
}

/** `lock`, which in a run's own instance (`key`, statewalker-root#793) leases that run alone. */
export function ownRunsOnly(key: string | undefined, lock: RunLock): RunLock {
  if (key === undefined) return lock;
  return { acquire: async (run) => (run === key ? lock.acquire(run) : undefined) };
}

async function makeHost(ctx: FsmContext): Promise<EngineHost> {
  const { state } = ctx;
  // a run's own instance (statewalker-root#793) runs its main instance's library set and agents
  if (ctx.key !== undefined && state.get("library") === undefined) {
    const { library, agents } = await instancesOf<RunMethods>(ctx).main.settings();
    state.put("library", library);
    if (agents !== undefined) state.put("agents", agents);
  }
  const files = await instanceFiles(ctx);
  const store = filesRunStore(files);
  const clock = alarmClock({
    setAlarm: async (at) => ctx.alarm.set(typeof at === "number" ? at : at.getTime()),
    deleteAlarm: async () => ctx.alarm.delete(),
  });
  const history = createHistory(store, { vcs: webrunVcs({ reflog: false }) });
  const views = createStateViews({ surfaces: requestSurfaces });
  const set = state.get("library") ?? "apps";
  const library = isLibrarySet(set) ? set : "apps";
  const loader = libraryLoader(
    library,
    instanceLoader(ctx, (hash) => readBundleFiles(files, hash)),
  );
  // each call's level, on the actor object that call binds (#336): a concurrent call of the same
  // user at another level (a stale panel) never changes it; an actor no call bound has none
  const levels = new WeakMap<Actor, Level>();
  const principals = new WeakMap<Actor, Principal>();
  let api: EngineApi | undefined;
  const ownerOf = async (run: string) => (await api?.run(HOST, run))?.owner;
  const policy: AccessPolicy = {
    async can(actor, act, target) {
      if (actor.kind === HOST.kind && actor.id === HOST.id) return true;
      if (actor.kind !== "person") return false;
      const owner =
        (act === "run.cancel" || act === "run.answer") && target.run
          ? await ownerOf(target.run)
          : undefined;
      return grants(levels.get(actor), act, actor.id, owner?.id);
    },
    hasRole: () => false,
  };
  const adapters = {
    scripted: scriptedAdapter({ loader }),
    recorded: recordedAdapter(recordedCalls(history)),
    model: modelAdapter(ctx, async (run) => (await ownerOf(run))?.id),
  };
  const engine = createEngine({
    runStore: store,
    clock,
    loader,
    policy,
    extensions: [history.extension, views.extension],
    // agent states play their bundle's scripted stand-ins (the examples' agents), as
    // statewalker-fsm's apps run them, or the application's model provider through the runtime
    // half (`model`, agents.ts), as the application's setting `agents` picks (`application`);
    // `recorded` replays the calls of the run an alternative branched from (Restart from here, a
    // registered run's scenarios)
    agents: createAgents({
      adapters: { ...adapters, application: defaultAdapter(state, adapters) },
      default: "application",
    }),
  });
  const hosted = await hostEngine({
    engine,
    history,
    library: { ...filesProcessLibrary(files), loader },
    // the instance's own lock: an engine made over the same storage after an eviction takes over;
    // a run's own instance advances that run alone (a Restart from here keeps the original's copy
    // there, never resumed: the original's own instance advances it)
    lock: ownRunsOnly(ctx.key, durableObjectRunLock(state)),
    actor: HOST,
    bundles: Promise.resolve(LIBRARIES[library].BUNDLES),
  });
  api = hosted.api;
  const held = new Set((await hosted.api.runs(HOST)).map((r) => r.run));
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
    files,
    actor(who) {
      const actor = actorOf(who);
      levels.set(actor, who.level as Level);
      principals.set(actor, who);
      return actor;
    },
    as(who) {
      const actor = actorOf(who);
      levels.set(actor, who.level as Level);
      principals.set(actor, who);
      return bindActor(hosted.api, actor);
    },
    principal: (actor) =>
      actor.kind === HOST.kind && actor.id === HOST.id ? null : principals.get(actor),
    settle,
    async wake() {
      // where each run stands: its status, the last history entry its index holds, and the
      // states it is in (a timer that moves a running run on to a state waiting for nobody
      // leaves its index entry as it was until the run's next commit)
      const mark = (r: {
        run: string;
        status: string;
        live: boolean;
        stamp?: string;
        endedAt?: number;
      }) =>
        `${r.status} ${r.live} ${r.stamp ?? ""} ${r.endedAt ?? ""} ${engine.handle(r.run)?.activePath().join("/") ?? ""}`;
      const before = new Map((await hosted.api.runs(HOST)).map((r) => [r.run, mark(r)]));
      clock.fire();
      for (const { run, live } of await hosted.api.runs(HOST)) if (live) await settle(run);
      return (await hosted.api.runs(HOST))
        .filter((r) => before.get(r.run) !== mark(r))
        .map((r) => r.run);
    },
    debuggers: new Map(),
    library,
    held,
    nextRun() {
      for (;;) {
        const seq = state.get("seq") + 1;
        state.put("seq", seq);
        const run = `r${String(seq).padStart(4, "0")}`;
        if (!held.has(run)) return run;
      }
    },
  };
}
