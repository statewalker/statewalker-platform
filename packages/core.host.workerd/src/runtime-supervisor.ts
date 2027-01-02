// The app runtime's SUPERVISOR (statewalker/statewalker-root#982; ADR
// generic-fragment-do-and-run-time-loaded-code point 3): one Durable Object per app runtime that
// holds no runtime code of its own. It loads exactly ONE Worker Loader dynamic worker per
// repository version, code id `runtime@<repository version>`, and runs the app runtime in its
// facet "runtime":
//
//   the host release's runtime modules   the runtime core (this module's `runtimeFacet`), the
//                                        platform modules fragments import, and the compiled-in
//                                        catalog (`RuntimeRelease`), built once per host release
//   one module per installed archive     its runtime half, `<id>@<runtime hash>.js`, from the
//                                        host's archive store (STORE), in the runtime owner's scope
//   main.js                              imports those only, and exports the facet's class
//
// Adapters still compose in process, inside the facet. The runtime asks for new code through its
// repository port (`reload`, core.host runtime-cell.ts `RepositoryPort`) when install,
// upgrade or remove change its resolved section (one such call at a time, `CHANGES`); once the call
// that asked returns, the supervisor aborts the facet, starts it on the new code (its SQLite stays)
// and calls `settle`, which applies the change that waited for that code, or goes back. The
// supervisor keeps the repository it runs in its own storage, so a woken object starts on the right
// code at once.
//
// What a facet cannot hold, it reaches through this Worker's entrypoints, given as `ctx.exports`
// stubs in its env: the namespaces (`RuntimeNamespace`) and the supervisor itself
// (`RuntimeSupervision`: the alarm, which a facet cannot set, `reload` and `apply`). Once the runtime has
// installed an archive, each stub answers for that runtime and its owner only (`Scope`). An application's
// Worker exports both under these names. Of the Worker's text variables only those the runtime reads
// pass (`RUNTIME_VARIABLES`): the facet also runs the code of installed archives, which must not see
// the key that signs tokens or a deployment's other secrets. No other binding reaches the facet.
//
// On workerd, CellB on Node and CellB in the browser (statewalker/cellb.dev#500, #501 and #556).

import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import {
  ADDRESSES_OBJECT,
  type AlarmPort,
  type AnyStub,
  dropTables,
  INSTALLS_OFF,
  installsAllowed,
  isEdgeOnly,
  METHODS,
  PEOPLE,
  type Repository,
  type RepositoryPort,
  repositoryVersion,
  STORE_OBJECT,
  type StoredArchive,
  tablesOf,
} from "@statewalker/core.host";
import { type AnyFragment, type Catalog, instanceOf } from "@statewalker/core.sdk";
import { KEY_PREFIX } from "@statewalker/core.sdk/access";
import { pinnedArgs } from "./instance-call.js";
import { COMPATIBILITY_DATE, FacetSlot, type Facets, type ModulesMap } from "./supervision.js";
import { type DurableObjectClass, runtimeWorker } from "./worker.js";

export type { ModulesMap } from "./supervision.js";

/** The host release's runtime modules: built once per release (the devkit's
 * `buildRuntimeRelease`), never per fragment. */
export interface RuntimeRelease {
  /** The map, each module named by its specifier: `@statewalker/core.host.workerd/worker`, the
   * platform modules the archives import, and `catalog`. */
  modules: ModulesMap;
  /** The module whose default export is the compiled-in `Catalog`. */
  catalog: string;
  /** The map's content hash: which release built it. */
  hash: string;
}

/** The Worker's text variables that the runtime reads, and so the only ones its facet gets. */
export const RUNTIME_VARIABLES = [
  "AUTH_PUBLIC_KEY",
  "AUTH_ARRIVALS",
  "AUTH_DEV",
  "AUTH_OPEN",
  "RUNTIME_REMOVAL_DAYS",
  "PUBLIC_ORIGIN",
];

/** The facet's env: the variables the runtime reads, and stubs of its namespaces and its supervisor. */
interface FacetEnv {
  SUPERVISOR: SupervisionStub;
  [binding: string]: unknown;
}

/** `RuntimeSupervision` as the facet calls it. */
interface SupervisionStub {
  setAlarm(name: string, at: number): Promise<void>;
  deleteAlarm(name: string): Promise<void>;
  reload(name: string, repository: Repository, acting?: boolean): Promise<void>;
  apply(name: string): Promise<void>;
}

/** The app runtime's class inside its facet: `catalog` with `fragments` (the installed archives'
 * runtime halves) added or in place of the compiled-in ones, its alarm and its repository through
 * the supervisor. What a runtime's generated main exports. */
export function runtimeFacet(catalog: Catalog, fragments: AnyFragment[]): DurableObjectClass {
  const all: Catalog = {
    ...catalog,
    fragments: new Map([...catalog.fragments, ...fragments.map((f) => [f.id, f] as const)]),
  };
  const nameOf = (ctx: { id: { name?: string } }) => ctx.id.name ?? "";
  const Runtime = runtimeWorker(all, {
    alarms: ({ ctx, env }): AlarmPort => {
      const supervisor = (env as FacetEnv).SUPERVISOR;
      return {
        set: (at) => void supervisor.setAlarm(nameOf(ctx), at),
        delete: () => void supervisor.deleteAlarm(nameOf(ctx)),
      };
    },
    repository: ({ ctx, env }): RepositoryPort => ({
      off: !!(env as FacetEnv).INSTALLS_OFF,
      reload: (repository, acting) =>
        (env as FacetEnv).SUPERVISOR.reload(nameOf(ctx), repository, acting),
      apply: () => (env as FacetEnv).SUPERVISOR.apply(nameOf(ctx)),
    }),
  }).AppRuntimeDO as unknown as new (
    ctx: unknown,
    env: unknown,
  ) => object;
  // the namespaces as the runtime calls them: `getByName(name).call(method, args)`, each call
  // one call of the entrypoint (a stub an entrypoint returned would not outlive its first call)
  const namespace = (stub: NamespaceStub) => ({
    getByName: (name: string) => ({
      call: (method: string, args: unknown[]) => stub.call(name, method, args),
      fetch: (request: Request) => stub.fetchOf(name, request),
    }),
  });
  return class extends Runtime {
    constructor(ctx: unknown, env: FacetEnv) {
      const bindings = Object.fromEntries(
        NAMESPACES.filter((b) => env[b]).map((b) => [b, namespace(env[b] as NamespaceStub)]),
      );
      super(ctx, { ...env, ...bindings });
    }
  } as unknown as DurableObjectClass;
}

/** `RuntimeNamespace` as the facet calls it. */
interface NamespaceStub {
  call(name: string, method: string, args: unknown[]): Promise<unknown>;
  fetchOf(name: string, request: Request): Promise<Response>;
}

/** The module name of an archive's runtime half in the runtime's code. */
const moduleOf = (archive: StoredArchive) =>
  `${archive.manifest.id}@${archive.manifest.halves.runtime.hash}.js`;

/** The runtime's code for `release` and the installed `archives`: the release's map, one module
 * per archive's runtime half, and a main that imports only those. */
export function runtimeCode(
  release: RuntimeRelease,
  archives: StoredArchive[],
): { mainModule: string; modules: ModulesMap } {
  const halves = archives.map((a) => ({
    name: moduleOf(a),
    code: a.files[a.manifest.halves.runtime.file] as string,
  }));
  const main = [
    `import { runtimeFacet } from "@statewalker/core.host.workerd/worker";`,
    `import catalog from ${JSON.stringify(release.catalog)};`,
    ...halves.map((h, i) => `import f${i} from ${JSON.stringify(`./${h.name}`)};`),
    `export const AppRuntimeDO = runtimeFacet(catalog, [${halves.map((_, i) => `f${i}`).join(", ")}]);`,
  ].join("\n");
  return {
    mainModule: "main.js",
    modules: {
      ...release.modules,
      ...Object.fromEntries(halves.map((h) => [h.name, h.code])),
      "main.js": main,
    },
  };
}

// ---- what the supervisor uses of workerd's API ---------------------------------------------------

interface Facet {
  call(method: string, args: unknown[]): Promise<unknown>;
  fetch(request: Request): Promise<Response>;
}
interface Loader {
  get(
    id: string,
    code: () => Promise<{
      compatibilityDate: string;
      mainModule: string;
      modules: ModulesMap;
      env: Record<string, unknown>;
    }>,
  ): { getDurableObjectClass(name: string): unknown };
}
type Entrypoint = (options: { props: Record<string, unknown> }) => unknown;
interface SupervisorCtx {
  id: { name?: string };
  storage: {
    sql: Parameters<typeof tablesOf>[0]["sql"];
    kv: {
      get(key: string): unknown;
      put(key: string, value: unknown): void;
      delete(key: string): unknown;
    };
    setAlarm(at: number): Promise<void>;
    deleteAlarm(): Promise<void>;
  };
  waitUntil(work: Promise<unknown>): void;
  facets: Facets<Facet>;
  exports: Record<string, Entrypoint>;
}
interface SupervisorEnv {
  LOADER: Loader;
  STORE?: { getByName(name: string): AnyStub };
  [binding: string]: unknown;
}

/** The namespaces the runtime's facet reaches, by binding: those the runtime calls. */
const NAMESPACES = ["FRAGMENT", "PROFILE", "STORE", "ADDRESSES"];

/** Throws where the operator of this server has not turned installing on. What was installed before
 * they turned it off does not start: neither does its workspace, until they turn it on again. */
function refuseWhereOff(repository: Repository | undefined) {
  if (Object.keys(repository?.resolved ?? {}).length && !installsAllowed())
    throw new Error(INSTALLS_OFF);
}

/** The methods that create a runtime. */
const CREATES = ["create", "importRuntime"];

/** The methods that may change which code the runtime needs (`reload`). They run one at a time: the
 * runtime does not say which call asked for its new code, and only that one may get its error. */
const CHANGES = ["install", "remove", "upgradeFragment", "consent"];

/** How long new code waits for the calls that ran when it was asked for, once one of them is over
 * (ms): the others may include one that runs for minutes, which then ends with the old code. */
const OTHERS = 10_000;
/** How long the code that goes has to close its connections (ms). */
const LEAVES = 1_000;

/** What the runtime's own objects tell it or ask of it: often in the middle of the change of
 * another call, or of a view's action, which such a call's end does not end. */
const INTERNAL: readonly string[] = METHODS.runtime.internal;

/** Whose facet it is: the app runtime and its owner. The supervisor records it when the runtime
 * asks for its first archive, so while the facet still runs only the host's own code, and keeps it
 * for good, also once the runtime is deleted: whatever installed code left behind (its storage, a
 * worker that still runs) stays its owner's, and the name is not another owner's to take. */
interface Scope {
  runtime: string;
  owner: string;
}

/** Throws unless a facet of `scope` may call `method` of the object `name`: its runtime's
 * fragment instances, its owner's profile (and its runtime's own entry in the profiles of the
 * people it is shared with, and their public keys), its owner's archives, and its own public
 * addresses. */
function checkScope(
  { runtime, owner }: Scope,
  binding: string,
  name: string,
  method: string,
  args: unknown[],
) {
  const allowed =
    binding === "FRAGMENT"
      ? instanceOf(name)?.appRuntime === runtime
      : binding === "PROFILE"
        ? // how a person signs in is the edge's alone: installed code gives nobody's name away
          (name === owner && !isEdgeOnly("profile", method)) ||
          method === "principal" || // a public key, for whoever the runtime is shared with
          (name === PEOPLE && (method === "hostTrusts" || method === "hostIsKept")) || // what who asks may do here
          // whether the key of an arriving application's owner has a name here
          (name.startsWith(KEY_PREFIX) && method === "isNamed") ||
          (name === PEOPLE && ["hostLimits", "hostRoom"].includes(method) && args[0] === owner) ||
          // what it is in the host's list of applications: its owner's, who pays for what it uses
          (name === PEOPLE &&
            method === "hostApplication" &&
            args[0] === runtime &&
            (args[1] as { owner?: unknown } | undefined)?.owner === owner) ||
          // its name there, and what it used
          (name === PEOPLE &&
            ["hostRenameApplication", "hostForgetApplication", "hostUse"].includes(method) &&
            args[0] === runtime) ||
          ((method === "listRuntime" || method === "unlistRuntime") && args[0] === runtime)
        : binding === "ADDRESSES"
          ? name === ADDRESSES_OBJECT && !isEdgeOnly("addresses", method) && args[0] === runtime
          : binding === "STORE" &&
            name === STORE_OBJECT &&
            args[0] === owner &&
            ((method !== "use" && method !== "release") || args[1] === runtime);
  if (!allowed) throw new Error(`Not this app runtime's: ${binding} "${name}" ${method}`);
}

/** What `runtimeSupervisor` returns: the classes an application's Worker exports under these
 * names. */
export interface RuntimeSupervisor {
  /** The app runtime's Durable Object: the supervisor (bound as `RUNTIME`). */
  AppRuntimeDO: DurableObjectClass;
  /** A namespace of this Worker as the facet holds it (`ctx.exports`). */
  RuntimeNamespace: new (
    ctx: never,
    env: never,
  ) => object;
  /** The supervisor as its facet reaches it: the alarm, `reload` and `apply`. */
  RuntimeSupervision: new (
    ctx: never,
    env: never,
  ) => object;
}

/**
 * The app runtime's supervisor over `release`: `AppRuntimeDO` loads the runtime's code per
 * repository version and runs it in a facet. The Worker binds a Worker Loader as `LOADER` and the
 * archive store as `STORE`, and exports `RuntimeNamespace` and `RuntimeSupervision` beside it.
 */
export function runtimeSupervisor(release: RuntimeRelease): RuntimeSupervisor {
  class AppRuntimeDO extends DurableObject<SupervisorEnv> {
    get #ctx() {
      return this.ctx as unknown as SupervisorCtx;
    }
    /** The facet, on the code of the runtime's repository. */
    #slot = new FacetSlot(this.#ctx.facets, "runtime");
    /** A repository the runtime asked for during the call in progress (`reload`). */
    #requested: Repository | undefined;
    /** Whether it may start: not while a view's action that asked for it runs (`apply`). */
    #ready = false;

    /** The repository the runtime's code holds: the supervisor's own record. */
    get #repository(): Repository | undefined {
      return this.#ctx.storage.kv.get("repository") as Repository | undefined;
    }

    /** Whose facet it is, once it installed an archive. */
    get #scope(): Scope | undefined {
      return this.#ctx.storage.kv.get("scope") as Scope | undefined;
    }

    async #codeId(repository = this.#repository) {
      return `runtime@${await repositoryVersion(repository?.resolved ?? {})}`;
    }

    /** How often this object's runtime went (`alarm`): a start asked for before is asked again. */
    #gone = 0;

    /** How often the repository changed. */
    #version = 0;

    /** The facet on the code of the runtime's repository (started, or started again on new code).
     * Installed code never starts without a record of whose it is. */
    async #facet(): Promise<Facet> {
      const [gone, repository, scope] = [this.#gone, this.#repository, this.#scope];
      if (!scope && Object.keys(repository?.resolved ?? {}).length)
        throw new Error("This app runtime has installed fragments and no record of its owner");
      refuseWhereOff(repository);
      const [version, id] = [this.#version, await this.#codeId(repository)];
      // its code may have changed meanwhile: the old one does not come back
      if (gone !== this.#gone || version !== this.#version) return this.#facet();
      // the pages of the code that goes connect to the one that comes
      const runs = this.#slot.running;
      if (runs !== undefined && runs !== id && this.#last) {
        this.#leaving ??= this.#leave(this.#last);
        await this.#leaving;
        // another call may have started the new code meanwhile
        if (gone !== this.#gone || version !== this.#version || this.#slot.running !== runs)
          return this.#facet();
      }
      this.#leaving = undefined;
      const facet = this.#slot.get(id, async () => {
        // a loaded worker is kept, with its env, under its id: installed code gets one for each
        // runtime and owner, never another user's with the same archives
        const own = scope && `${encodeURIComponent(scope.owner)}/${scope.runtime}/`;
        const worker = this.env.LOADER.get(`${own ?? ""}${id}`, async () => ({
          compatibilityDate: COMPATIBILITY_DATE,
          ...runtimeCode(release, await this.#archives(repository)),
          env: this.#facetEnv(scope),
        }));
        return { class: worker.getDurableObjectClass("AppRuntimeDO"), id: this.ctx.id };
      });
      this.#last = facet;
      this.#adopted ??= this.#adopt(facet);
      try {
        await this.#adopted;
      } catch (e) {
        this.#adopted = undefined;
        throw e;
      }
      return facet;
    }

    /** The facet as it was asked for last, and its end of its connections in progress. */
    #last: Facet | undefined;
    #leaving: Promise<void> | undefined;

    /** Has `facet` close its connections, for a while: its code may answer no more, or be of an older
     * release that knows no such call. */
    async #leave(facet: Facet): Promise<void> {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        facet.call("leave", []).then(
          () => {},
          () => {},
        ),
        new Promise<void>((go) => {
          timer = setTimeout(go, LEAVES);
        }),
      ]);
      clearTimeout(timer);
    }

    /** That the facet has what this object kept for it. */
    #adopted: Promise<void> | undefined;

    /** Hands the facet what the runtime stored in this object itself, before its application had a
     * supervisor. This object's own copy goes once the facet has it. */
    async #adopt(facet: Facet) {
      const storage = this.ctx.storage as unknown as Parameters<typeof dropTables>[0];
      const tables = tablesOf(storage);
      if (!tables.length) return;
      await facet.call("adopt", [tables]);
      dropTables(storage);
    }

    /** The installed archives of `repository`, from the host's store: their runtime halves alone. */
    async #archives(repository: Repository | undefined): Promise<StoredArchive[]> {
      const resolved = Object.entries(repository?.resolved ?? {});
      if (!resolved.length) return [];
      const store = this.env.STORE?.getByName(STORE_OBJECT);
      if (!store) throw new Error("This host has no archive store");
      return Promise.all(
        resolved.map(async ([id, r]) => {
          const archive = (await store.call("get", [
            repository?.owner,
            id,
            r.archive,
            ["runtime"],
          ])) as StoredArchive | undefined;
          if (!archive) throw new Error(`No archive ${id}@${r.archive} in the store`);
          return archive;
        }),
      );
    }

    #facetEnv(scope: Scope | undefined): FacetEnv {
      const exports = this.#ctx.exports;
      const vars = Object.fromEntries(
        RUNTIME_VARIABLES.filter((name) => typeof this.env[name] === "string").map((name) => [
          name,
          this.env[name],
        ]),
      );
      const bindings = Object.fromEntries(
        NAMESPACES.filter((b) => this.env[b]).map((binding) => [
          binding,
          exports.RuntimeNamespace?.({ props: { binding, scope } }),
        ]),
      );
      return {
        ...vars,
        ...bindings,
        ...(installsAllowed() ? {} : { INSTALLS_OFF: "1" }),
        SUPERVISOR: exports.RuntimeSupervision?.({ props: { scope } }) as SupervisionStub,
      };
    }

    /** The last of the calls of `CHANGES` that run or wait, if any does. */
    #changing: Promise<unknown> | undefined;

    /** Runs `change` once those before it have their results. */
    async #inTurn(change: () => Promise<unknown>): Promise<unknown> {
      const before = this.#changing;
      const its = (async () => {
        await before;
        return change();
      })();
      const over = its.catch(() => {});
      this.#changing = over;
      try {
        return await its;
      } finally {
        if (this.#changing === over) this.#changing = undefined;
      }
    }

    /** Runs `call` on the facet; then, while the runtime asked for new code, starts it on that
     * code and settles the change: the call fails if the change doesn't apply. While a call of
     * `CHANGES` runs, that is its alone (`changes`), whichever call ends first. */
    async #around(call: (facet: Facet) => Promise<unknown>, changes = false): Promise<unknown> {
      const its = {};
      this.#calls.add(its);
      try {
        return await this.#callAndSettle(call, changes, its);
      } finally {
        this.#over(its);
      }
    }

    /** The calls in progress whose end starts the code asked for. */
    #calls = new Set<object>();
    /** Those that ran when it was asked for: the one that asked is among them, and the supervisor
     * can't tell which. The new code would end them, so it starts once they all answered. */
    #asking = new Set<object>();
    /** Told when `#asking` gets empty. */
    #answered: (() => void)[] = [];
    /** The start in progress, for the calls that waited with the one that makes it. */
    #settling: Promise<unknown> | undefined;
    /** The runtime's objects' own calls in progress. */
    #told = 0;

    #over(call: object) {
      this.#calls.delete(call);
      if (this.#asking.delete(call) && !this.#asking.size)
        for (const go of this.#answered.splice(0)) go();
    }

    /** Runs a call of `INTERNAL`: it neither starts new code nor fails with it. */
    async #tell(call: (facet: Facet) => Promise<unknown>): Promise<unknown> {
      this.#told++;
      try {
        return await call(await this.#facet());
      } finally {
        this.#told--;
        if (this.#ready) this.#start();
      }
    }

    async #callAndSettle(call: (facet: Facet) => Promise<unknown>, changes: boolean, its: object) {
      let value: unknown;
      let error: unknown;
      let failed = false;
      try {
        value = await call(await this.#facet());
      } catch (e) {
        [error, failed] = [e, true];
      }
      const asked = this.#asking.has(its);
      this.#over(its);
      // a call that began later leaves the new code to those that ran before it, and never waits for
      // it: the runtime may be making that call as it starts
      if (asked || changes || (!this.#asking.size && !this.#settling)) {
        if (!changes && this.#asking.size) await this.#others();
        await this.#settling;
        const settling = this.#settle(changes);
        const over = settling.catch(() => {});
        this.#settling = over;
        try {
          await settling;
        } catch (e) {
          if (!failed) [error, failed] = [e, true];
        } finally {
          if (this.#settling === over) this.#settling = undefined;
        }
      }
      if (failed) throw error;
      return value;
    }

    /** Until the other calls of `#asking` answered, for a while: one may take very long. */
    async #others() {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        new Promise<void>((go) => this.#answered.push(go)),
        new Promise<void>((go) => {
          timer = setTimeout(go, OTHERS);
        }),
      ]);
      clearTimeout(timer);
    }

    /** Starts the code asked for, if it may start now, and settles the change; throws when it does
     * not apply. */
    async #settle(changes: boolean): Promise<void> {
      let error: unknown;
      let failed = false;
      // at most a change and the way back to the previous code, twice over
      const may = () => this.#requested && this.#ready && (changes || !this.#changing);
      for (let i = 0; may() && i < 4; i++) {
        const gone = this.#gone;
        const previous = this.#repository;
        const requested = this.#requested as Repository;
        this.#ctx.storage.kv.put("repository", requested);
        this.#version++;
        this.#requested = undefined;
        try {
          await (await this.#facet()).call("settle", [requested]);
        } catch (e) {
          if (!failed) [error, failed] = [e, true];
          // the new code did not start (an archive that doesn't link or throws when evaluated):
          // back to the previous code, where `settle` drops the change
          if (
            (await this.#codeId(previous)) !== (await this.#codeId(requested)) &&
            !this.#requested &&
            gone === this.#gone
          )
            this.#requested = previous ?? { owner: requested.owner, resolved: {} };
        }
      }
      if (failed) throw error;
    }

    async call(method: string, args: unknown[] = []): Promise<unknown> {
      const entry = method === "entry";
      const asked = entry ? String(args[2]) : method;
      if (CREATES.includes(asked)) {
        // a new runtime under this name starts once the old one is gone altogether
        await this.#closing;
        const [options] = (entry ? args[3] : args) as [{ owner?: unknown }?];
        const scope = this.#scope;
        if (scope && options?.owner !== scope.owner) {
          const error = `The name ${scope.runtime} was another owner's: choose another`;
          if (entry) return { status: 409, error };
          throw new Error(error);
        }
      }
      // the debug route's inspection is the supervisor's own (the runtime answers it unsupervised)
      if (method === "supervision") return this.supervision();
      const run = (facet: Facet) => facet.call(method, args);
      const answer = await (CHANGES.includes(asked)
        ? this.#inTurn(() => this.#around(run, true))
        : INTERNAL.includes(method)
          ? this.#tell(run)
          : this.#around(run));
      // which archive a server part runs is read in the owner's scope, whatever the facet says
      const scope = this.#scope;
      return method === "resolvedOf" && scope && answer
        ? { ...answer, owner: scope.owner }
        : answer;
    }

    /** The runtime's WebSocket upgrades (worker.ts `AppRuntimeDO.fetch`), answered by the facet. */
    async fetch(request: Request) {
      return (await this.#facet()).fetch(request);
    }

    /** The alarm in progress, if one is. */
    #closing: Promise<void> | undefined;

    /** The supervisor's alarm is the facet's (a removed runtime's window closing). */
    async alarm() {
      const closing = this.#close();
      this.#closing = closing.catch(() => {});
      try {
        await closing;
      } finally {
        this.#closing = undefined;
      }
    }

    /** A runtime that is gone leaves no code and no data: its owner may make a new one under its
     * name, on the host's own code. The facet says whether it is gone; one that lies loses its own
     * runtime only. */
    async #close() {
      await this.#tell((facet) => facet.call("alarm", []));
      const left = (await (await this.#facet()).call("dump", [])) as { config?: unknown };
      if (left?.config !== undefined) return;
      this.#gone++;
      this.#requested = undefined;
      this.#ctx.storage.kv.delete("repository");
      await this.#slot.delete();
    }

    // ---- what the facet calls (RuntimeSupervision) ----------------------------------------------

    setAlarm(at: number) {
      return this.#ctx.storage.setAlarm(at);
    }

    deleteAlarm() {
      return this.#ctx.storage.deleteAlarm();
    }

    /** The runtime's repository changed: its next code, once the current call returns. The first
     * change records whose facet it is; the archives are that owner's from then on. `acting`: a
     * view's action runs, which asked for it if no call did, and gets its answer first (`apply`). */
    reload(runtime: string, repository: Repository, acting = false) {
      refuseWhereOff(repository);
      const scope = this.#scope ?? { runtime, owner: repository.owner };
      this.#ctx.storage.kv.put("scope", scope);
      this.#requested = { owner: scope.owner, resolved: { ...repository.resolved } };
      this.#ready = !acting || this.#calls.size > 0;
      this.#asking = new Set(this.#calls);
    }

    /** The code asked for may start: no view's action runs. */
    apply() {
      this.#ready = true;
      this.#start();
    }

    /** Starts the code asked for, unless a call runs, whose end does. Answers at once: the facet
     * that asks goes as its new code starts. */
    #start() {
      if (this.#requested && !this.#calls.size && !this.#told)
        // its failure is the runtime's to tell (`Fragments.failed`)
        this.#ctx.waitUntil(this.#around(async () => {}).catch(() => {}));
    }

    /** What the facet runs, how often it started, and the dynamic workers this object holds. */
    async supervision() {
      const stats = this.#slot.stats();
      return { supervised: true, ...stats, code: stats.code ?? (await this.#codeId()) };
    }
  }

  /** A namespace of this Worker as the facet reaches it (its binding in `props`): a call, or a
   * request, of the object `name`. */
  class RuntimeNamespace extends WorkerEntrypoint<Record<string, unknown>> {
    #of(name: string, method: string, args: unknown[]) {
      const { binding, scope } = (this.ctx as { props: { binding: string; scope?: Scope } }).props;
      if (!NAMESPACES.includes(binding)) throw new Error(`No namespace ${binding}`);
      if (scope) checkScope(scope, binding, name, method, args);
      return (this.env[binding] as { getByName(n: string): AnyStub }).getByName(name);
    }
    call(name: string, method: string, args: unknown[]) {
      const { binding } = (this.ctx as { props: { binding: string } }).props;
      const sent = binding === "FRAGMENT" ? pinnedArgs(name, method, args) : args;
      return this.#of(name, method, sent).call(method, sent);
    }
    fetchOf(name: string, request: Request) {
      return this.#of(name, "fetch", []).fetch(request);
    }
  }

  /** The supervisor of the runtime `name`, as its facet reaches it. */
  class RuntimeSupervision extends WorkerEntrypoint<Record<string, unknown>> {
    #of(name: string) {
      const { scope } = (this.ctx as { props: { scope?: Scope } }).props;
      if (scope && scope.runtime !== name) throw new Error(`Not this app runtime's: "${name}"`);
      return (this.env.RUNTIME as { getByName(n: string): AppRuntimeDO }).getByName(name);
    }
    setAlarm(name: string, at: number) {
      return this.#of(name).setAlarm(at);
    }
    deleteAlarm(name: string) {
      return this.#of(name).deleteAlarm();
    }
    reload(name: string, repository: Repository, acting?: boolean) {
      return this.#of(name).reload(name, repository, acting);
    }
    apply(name: string) {
      return this.#of(name).apply();
    }
  }

  return { AppRuntimeDO, RuntimeNamespace, RuntimeSupervision };
}
