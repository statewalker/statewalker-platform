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
// upgrade or remove change its resolved section; once the call that asked returns, the supervisor
// aborts the facet, starts it on the new code (its SQLite stays) and calls `settle`, which applies
// the change that waited for that code, or goes back. The supervisor keeps the repository it runs
// in its own storage, so a woken object starts on the right code at once.
//
// What a facet cannot hold, it reaches through this Worker's entrypoints, given as `ctx.exports`
// stubs in its env: the namespaces (`RuntimeNamespace`) and the supervisor itself
// (`RuntimeSupervision`: the alarm, which a facet cannot set, and `reload`). An application's
// Worker exports both under these names. Of the Worker's text variables only those the runtime reads
// pass (`RUNTIME_VARIABLES`): the facet also runs the code of installed archives, which must not see
// the key that signs tokens or a deployment's other secrets. No other binding reaches the facet.
//
// On workerd, CellB on Node and CellB in the browser (statewalker/cellb.dev#500, #501 and #556).

import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import {
  type AlarmPort,
  type AnyStub,
  type Repository,
  type RepositoryPort,
  repositoryVersion,
  STORE_OBJECT,
  type StoredArchive,
} from "@statewalker/core.host";
import type { AnyFragment, Catalog } from "@statewalker/core.sdk";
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
const RUNTIME_VARIABLES = ["AUTH_PUBLIC_KEY", "RUNTIME_REMOVAL_DAYS"];

/** The facet's env: the variables the runtime reads, and stubs of its namespaces and its supervisor. */
interface FacetEnv {
  SUPERVISOR: SupervisionStub;
  [binding: string]: unknown;
}

/** `RuntimeSupervision` as the facet calls it. */
interface SupervisionStub {
  setAlarm(name: string, at: number): Promise<void>;
  deleteAlarm(name: string): Promise<void>;
  reload(name: string, repository: Repository): Promise<void>;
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
      reload: (repository) => (env as FacetEnv).SUPERVISOR.reload(nameOf(ctx), repository),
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
    kv: { get(key: string): unknown; put(key: string, value: unknown): void };
    setAlarm(at: number): Promise<void>;
    deleteAlarm(): Promise<void>;
  };
  facets: Facets<Facet>;
  exports: Record<string, Entrypoint>;
}
interface SupervisorEnv {
  LOADER: Loader;
  STORE?: { getByName(name: string): AnyStub };
  [binding: string]: unknown;
}

/** The namespaces the runtime's facet reaches, by binding (its `Env`). */
const NAMESPACES = ["RUNTIME", "FRAGMENT", "PROFILE", "STORE"];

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
  /** The supervisor as its facet reaches it: the alarm and `reload`. */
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

    /** The repository the runtime's code holds: the supervisor's own record. */
    get #repository(): Repository | undefined {
      return this.#ctx.storage.kv.get("repository") as Repository | undefined;
    }

    async #codeId(repository = this.#repository) {
      return `runtime@${await repositoryVersion(repository?.resolved ?? {})}`;
    }

    /** The facet on the code of the runtime's repository (started, or started again on new code). */
    async #facet(): Promise<Facet> {
      const id = await this.#codeId();
      const repository = this.#repository;
      return this.#slot.get(id, async () => {
        const worker = this.env.LOADER.get(id, async () => ({
          compatibilityDate: COMPATIBILITY_DATE,
          ...runtimeCode(release, await this.#archives(repository)),
          env: this.#facetEnv(),
        }));
        return { class: worker.getDurableObjectClass("AppRuntimeDO"), id: this.ctx.id };
      });
    }

    /** The installed archives of `repository`, from the host's store. */
    async #archives(repository: Repository | undefined): Promise<StoredArchive[]> {
      const resolved = Object.entries(repository?.resolved ?? {});
      if (!resolved.length) return [];
      const store = this.env.STORE?.getByName(STORE_OBJECT);
      if (!store) throw new Error("This host has no archive store");
      return Promise.all(
        resolved.map(async ([id, r]) => {
          const archive = (await store.call("get", [repository?.owner, id, r.archive])) as
            | StoredArchive
            | undefined;
          if (!archive) throw new Error(`No archive ${id}@${r.archive} in the store`);
          return archive;
        }),
      );
    }

    #facetEnv(): FacetEnv {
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
          exports.RuntimeNamespace?.({ props: { binding } }),
        ]),
      );
      return {
        ...vars,
        ...bindings,
        SUPERVISOR: exports.RuntimeSupervision?.({ props: {} }) as SupervisionStub,
      };
    }

    /** Runs `call` on the facet; then, while the runtime asked for new code, starts it on that
     * code and settles the change: the call fails if the change doesn't apply. */
    async #around(call: (facet: Facet) => Promise<unknown>): Promise<unknown> {
      let value: unknown;
      let error: unknown;
      let failed = false;
      try {
        value = await call(await this.#facet());
      } catch (e) {
        [error, failed] = [e, true];
      }
      // at most a change and the way back to the previous code, twice over
      for (let i = 0; this.#requested && i < 4; i++) {
        const previous = this.#repository;
        const requested = this.#requested;
        this.#ctx.storage.kv.put("repository", requested);
        this.#requested = undefined;
        try {
          await (await this.#facet()).call("settle", [requested]);
        } catch (e) {
          if (!failed) [error, failed] = [e, true];
          // the new code did not start (an archive that doesn't link or throws when evaluated):
          // back to the previous code, where `settle` drops the change
          if (
            !this.#requested &&
            (await this.#codeId(previous)) !== (await this.#codeId(requested))
          )
            this.#requested = previous ?? { owner: requested.owner, resolved: {} };
        }
      }
      if (failed) throw error;
      return value;
    }

    call(method: string, args: unknown[] = []) {
      // the debug route's inspection is the supervisor's own (the runtime answers it unsupervised)
      if (method === "supervision") return this.supervision();
      return this.#around((facet) => facet.call(method, args));
    }

    /** The runtime's WebSocket upgrades (worker.ts `AppRuntimeDO.fetch`), answered by the facet. */
    async fetch(request: Request) {
      return (await this.#facet()).fetch(request);
    }

    /** The supervisor's alarm is the facet's (a removed runtime's window closing). */
    async alarm() {
      await this.#around((facet) => facet.call("alarm", []));
    }

    // ---- what the facet calls (RuntimeSupervision) ----------------------------------------------

    setAlarm(at: number) {
      return this.#ctx.storage.setAlarm(at);
    }

    deleteAlarm() {
      return this.#ctx.storage.deleteAlarm();
    }

    /** The runtime's repository changed: its next code, once the current call returns. */
    reload(repository: Repository) {
      this.#requested = { owner: repository.owner, resolved: { ...repository.resolved } };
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
    #of(name: string) {
      const binding = (this.ctx as { props: { binding: string } }).props.binding;
      if (!NAMESPACES.includes(binding)) throw new Error(`No namespace ${binding}`);
      return (this.env[binding] as { getByName(n: string): AnyStub }).getByName(name);
    }
    call(name: string, method: string, args: unknown[]) {
      return this.#of(name).call(method, args);
    }
    fetchOf(name: string, request: Request) {
      return this.#of(name).fetch(request);
    }
  }

  /** The supervisor of the runtime `name`, as its facet reaches it. */
  class RuntimeSupervision extends WorkerEntrypoint<Record<string, unknown>> {
    #of(name: string) {
      return (this.env.RUNTIME as { getByName(n: string): AppRuntimeDO }).getByName(name);
    }
    setAlarm(name: string, at: number) {
      return this.#of(name).setAlarm(at);
    }
    deleteAlarm(name: string) {
      return this.#of(name).deleteAlarm();
    }
    reload(name: string, repository: Repository) {
      return this.#of(name).reload(repository);
    }
  }

  return { AppRuntimeDO, RuntimeNamespace, RuntimeSupervision };
}
