// The FRAGMENT SUPERVISOR (statewalker/statewalker-root#981; ADR
// generic-fragment-do-and-run-time-loaded-code point 2): how the generic FragmentDO runs a server
// half its app runtime installed from the host's archive store, with no fragment code in the host.
//
// The object, named `<app runtime>/<fragment id>[:<key>]`, keeps its `FragmentCell`: the envelope
// and the access checks, the alarm, the key registry, jobs and the purge stay the platform's. On
// each call the cell asks this module for the fragment's loaded server half: the runtime's
// resolved section names the archive (`resolvedOf`, so an upgrade reaches the next call), and the
// object then
//
//   - loads EXACTLY ONE dynamic worker, code id `<fragment id>@<server hash>[+loader]`, from the archive in
//     the store (`env.STORE`, scoped by the runtime's owner): the host's shared modules that the
//     archive's server module imports, that module, and a main over the facet entry (facet.ts);
//   - runs it in one facet, `server`, whose SQLite is the fragment's storage;
//   - on a new code id, aborts the facet and starts it on the new code: its storage stays;
//   - gives the dynamic worker an env with only what the archive's manifest declares: `LOADER`, a
//     forwarding stub of the host's Worker Loader (`LoaderForward`) for `bindings.loader`; no
//     other binding, secret or variable of the host.
//
// Each call passes the facet the cell's host for that call (core.app-runtime server-facet.ts
// `FacetHost`) as an `RpcTarget`: what the fragment's code reaches of the platform is bound to the
// call's runtime, instance and envelope. Keyed instances of one fragment share the code id, and so
// the dynamic worker; their facets are each their own object's.

import { RpcTarget, WorkerEntrypoint } from "cloudflare:workers";
import type {
  ArchiveManifest,
  FacetCall,
  FacetHost,
  LoadedServer,
  LoadedServers,
  StoredArchive,
} from "@statewalker/core.app-runtime";
import { STORE_OBJECT } from "@statewalker/core.app-runtime";
import { FACET_SPECIFIER, type SharedModulesMap, sharedModulesFor } from "./shared-modules.js";

/** The facet's name in its supervisor. */
const FACET = "server";
/** The facet's class in the dynamic worker's main. */
const FACET_CLASS = "ServerFacet";
const COMPATIBILITY_DATE = "2026-11-01";

type Call = { call(method: string, args: unknown[]): Promise<unknown> };
type Namespace = { getByName(name: string): Call };

/** The Worker Loader as the supervisor uses it (workerd's, CellB's, Cloudflare's). */
interface Loader {
  get(
    id: string,
    code: () => Promise<WorkerCode> | WorkerCode,
  ): {
    getDurableObjectClass(name: string): unknown;
    getEntrypoint(name?: string): { fetch(request: Request): Promise<Response> };
  };
}
interface WorkerCode {
  compatibilityDate: string;
  mainModule: string;
  modules: Record<string, string | { js: string }>;
  env?: Record<string, unknown>;
}

/** A facet's stub, as the supervisor calls it. */
interface FacetStub {
  has(method: string): Promise<boolean>;
  run(method: string, args: unknown[], call: FacetCall, host: FacetHost): Promise<unknown>;
  purge(): Promise<void>;
}

/** The part of a Durable Object's state the supervisor uses. */
export interface SupervisorState {
  id: unknown;
  facets: {
    get(name: string, start: () => Promise<{ class: unknown; id?: unknown }>): unknown;
    abort(name: string, reason: unknown): void;
    delete(name: string): void;
  };
  exports: Record<string, (options: { props: unknown }) => unknown>;
}

/** The bindings the supervisor reads from its Worker's env. */
export interface SupervisorEnv {
  RUNTIME: Namespace;
  STORE?: Namespace;
  LOADER?: Loader;
}

/** The cell's host for one call, as an `RpcTarget`: the facet calls it back over RPC. */
class CallHost extends RpcTarget implements FacetHost {
  #host: FacetHost;
  constructor(host: FacetHost) {
    super();
    this.#host = host;
  }
  accessCheck(uris: string[]) {
    return this.#host.accessCheck(uris);
  }
  emit(event: unknown) {
    return this.#host.emit(event);
  }
  ask(op: string, args: unknown[]) {
    return this.#host.ask(op, args);
  }
  alarmSet(at: number) {
    return this.#host.alarmSet(at);
  }
  alarmDelete() {
    return this.#host.alarmDelete();
  }
  instanceCall(key: string | null, method: string, args: unknown[]) {
    return this.#host.instanceCall(key, method, args);
  }
  instanceKeys() {
    return this.#host.instanceKeys();
  }
  instanceDelete(key: string) {
    return this.#host.instanceDelete(key);
  }
}

/** The dynamic worker of a server half: the shared modules its module imports, the module, and a
 * main over the facet entry. */
export function serverCode(
  archive: StoredArchive,
  shared: SharedModulesMap,
  env: Record<string, unknown> = {},
): WorkerCode {
  const half = archive.manifest.halves.server;
  if (!half) throw new Error(`${archive.manifest.id}: the archive has no server half`);
  const code = archive.files[half.file];
  if (typeof code !== "string")
    throw new Error(`${archive.manifest.id}: the archive has no module ${half.file}`);
  const builtin = (s: string) => /^(node|cloudflare):/.test(s);
  // its static imports must be there; one it reaches only at run time is given when it is
  const optional = (half.optional ?? []).filter((s) => shared.modules[s]);
  const modules = sharedModulesFor(shared, [
    FACET_SPECIFIER,
    ...half.imports.filter((s) => !builtin(s)),
    ...optional,
  ]);
  return {
    compatibilityDate: COMPATIBILITY_DATE,
    mainModule: "main.js",
    modules: {
      ...modules,
      [half.file]: code,
      "main.js": [
        `import * as half from "./${half.file}";`,
        `import { serverFacet } from "${FACET_SPECIFIER}";`,
        `export const ${FACET_CLASS} = serverFacet(half);`,
      ].join("\n"),
    },
    env,
  };
}

/** The names of what the dynamic worker's env may hold, by what the manifest declares. */
const declared = (manifest: ArchiveManifest) => (manifest.bindings?.loader ? ["LOADER"] : []);

/** The code id of an archive's server half: `<fragment id>@<server hash>`, and `+loader` when
 * the archive declares the loader. The Worker Loader keeps a worker's env by its id, and a server
 * half built alone (a `./server` entry) keeps its hash whatever the definition declares, so the
 * declared bindings are part of the id: two archives that differ only in them never share an env. */
export function codeIdOf(fragmentId: string, manifest: ArchiveManifest): string {
  const half = manifest.halves.server;
  if (!half) throw new Error(`"${fragmentId}" has no server half in its archive`);
  return `${fragmentId}@${half.hash}${declared(manifest).includes("LOADER") ? "+loader" : ""}`;
}

/**
 * The loaded server halves of the FragmentDO whose state is `ctx` (the `loaded` port of its
 * `FragmentCell`): `shared` is the host release's shared modules.
 */
export function fragmentSupervision(
  ctx: SupervisorState,
  env: SupervisorEnv,
  shared: SharedModulesMap,
): LoadedServers {
  /** The code id the facet runs, how many times it started, and the dynamic workers this object
   * asked the loader for since it woke. */
  let running: string | undefined;
  let starts = 0;
  const loaded = new Set<string>();
  /** The manifests read, by `<owner>/<id>@<archive>`: an archive never changes under its hash. */
  const manifests = new Map<string, ArchiveManifest>();

  const store = () => {
    if (!env.STORE) throw new Error("This host has no archive store (STORE)");
    return env.STORE.getByName(STORE_OBJECT);
  };
  const read = async (owner: string, id: string, hash: string) => {
    const archive = (await store().call("get", [owner, id, hash])) as StoredArchive | undefined;
    if (!archive) throw new Error(`No archive ${id}@${hash} in the store`);
    manifests.set(`${owner}/${id}@${hash}`, archive.manifest);
    return archive;
  };

  return {
    async of(appRuntime, fragmentId): Promise<LoadedServer | undefined> {
      const resolved = (await env.RUNTIME.getByName(appRuntime).call("resolvedOf", [
        fragmentId,
      ])) as { owner: string; archive: string } | null;
      if (!resolved) return undefined;
      const { owner, archive } = resolved;
      let pending: StoredArchive | undefined;
      let manifest = manifests.get(`${owner}/${fragmentId}@${archive}`);
      if (!manifest) {
        pending = await read(owner, fragmentId, archive);
        manifest = pending.manifest;
      }
      const codeId = codeIdOf(fragmentId, manifest);
      if (running !== undefined && running !== codeId) {
        ctx.facets.abort(FACET, new Error(`${fragmentId}: new code ${codeId}`));
        loaded.delete(running);
      }
      running = codeId;
      const names = declared(manifest);
      const facet = ctx.facets.get(FACET, async () => {
        starts++;
        if (!env.LOADER) throw new Error("This host has no Worker Loader (LOADER)");
        loaded.add(codeId);
        const worker = env.LOADER.get(codeId, async () => {
          const stored = pending ?? (await read(owner, fragmentId, archive));
          const facetEnv = names.includes("LOADER")
            ? { LOADER: ctx.exports.LoaderForward?.({ props: { prefix: codeId } }) }
            : {};
          return serverCode(stored, shared, facetEnv);
        });
        return { class: worker.getDurableObjectClass(FACET_CLASS), id: ctx.id };
      }) as FacetStub;
      return {
        has: (method) => facet.has(method),
        run: (method, args, call, host) => facet.run(method, args, call, new CallHost(host)),
      };
    },
    purge() {
      // the facet's storage goes with it, whichever code it ran
      if (running !== undefined) ctx.facets.abort(FACET, new Error("purged"));
      ctx.facets.delete(FACET);
      if (running !== undefined) loaded.delete(running);
      running = undefined;
    },
    stats: () => ({ code: running ?? null, starts, workers: [...loaded] }),
  };
}

/** The forwarding stub of the host's Worker Loader that a facet gets as `LOADER` when its
 * fragment declares `bindings.loader` (ADR point 7: a loader can't be handed out). Its code ids
 * are prefixed with the facet's own code id, so no fragment reaches another's dynamic workers or
 * the platform's. */
export function loaderForwardClass(): new (ctx: never, env: never) => object {
  return class LoaderForward extends WorkerEntrypoint<{ LOADER?: Loader }> {
    forward(
      id: string,
      code: () => Promise<WorkerCode> | WorkerCode,
      entrypoint: string | undefined,
      request: Request,
    ): Promise<Response> {
      const loader = this.env.LOADER;
      if (!loader) throw new Error("This host has no Worker Loader (LOADER)");
      const { prefix } = (this.ctx as { props: { prefix: string } }).props;
      return loader
        .get(`${prefix}/${String(id)}`, () => code())
        .getEntrypoint(entrypoint)
        .fetch(request);
    }
  };
}
