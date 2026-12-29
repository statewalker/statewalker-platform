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
// Each call passes the facet the cell's host for that call (core.host server-facet.ts
// `FacetHost`) as an `RpcTarget`: what the fragment's code reaches of the platform is bound to the
// call's runtime, instance and envelope. Keyed instances of one fragment share the code id, and so
// the dynamic worker; their facets are each their own object's.
//
// Its WORKFLOWS (statewalker/statewalker-root#983; ADR point 6) run on one Workflow of the host,
// `FragmentWorkflow` (workerd-config.ts `FRAGMENT_WORKFLOW`), whatever fragments are installed.
// Each instance's envelope names its app runtime, fragment and Workflow, and the archive it
// started with; `run` loads that archive's dynamic worker (the facet's code id, so no other worker)
// and forwards to its `WorkflowRunner`. An instance keeps its archive to its end: an upgrade reaches
// the instances created after it, and never the steps of one already running.

import { RpcTarget, WorkerEntrypoint, WorkflowEntrypoint } from "cloudflare:workers";
import type {
  ArchiveManifest,
  Env,
  FacetCall,
  FacetHost,
  LoadedServer,
  LoadedServers,
  StoredArchive,
  WorkflowHost,
  WorkflowOp,
} from "@statewalker/core.host";
import { STORE_OBJECT, workflowHost } from "@statewalker/core.host";
import {
  type JobStart,
  openWorkflowEvent,
  type Workflow,
  type WorkflowEvent,
  type WorkflowStep,
} from "@statewalker/core.sdk";
import type { ForwardedRun } from "./facet.js";
import { FACET_SPECIFIER, type SharedModulesMap, sharedModulesFor } from "./shared-modules.js";
import { COMPATIBILITY_DATE, FacetSlot, type Facets } from "./supervision.js";

/** The facet's name in its supervisor. */
const FACET = "server";
/** The facet's class in the dynamic worker's main. */
const FACET_CLASS = "ServerFacet";
/** The entrypoint that runs its Workflows, there too. */
const RUNNER_CLASS = "WorkflowRunner";

type Call = { call(method: string, args: unknown[]): Promise<unknown> };
type Namespace = { getByName(name: string): Call };

/** The Worker Loader as the supervisor uses it (workerd's, CellB's, Cloudflare's). */
interface Loader {
  get(
    id: string,
    code: () => Promise<WorkerCode> | WorkerCode,
  ): {
    getDurableObjectClass(name: string): unknown;
    getEntrypoint(name?: string): {
      fetch(request: Request): Promise<Response>;
      run(run: ForwardedRun, step: WorkflowStep, host: WorkflowHost): Promise<unknown>;
    };
    /** CellB's: ends the Worker's isolate at once. */
    dispose?(): void;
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
  facets: Facets;
  exports: Record<string, (options: { props: unknown }) => unknown>;
}

/** The bindings the supervisor reads from its Worker's env. */
export interface SupervisorEnv {
  RUNTIME: Namespace;
  STORE?: Namespace;
  LOADER?: Loader;
  /** The host's Workflow of loaded fragments (workerd-config.ts `FRAGMENT_WORKFLOW`). */
  FRAGMENT_WORKFLOW?: Workflow;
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
  workflowCall(name: string, op: WorkflowOp) {
    return this.#host.workflowCall(name, op);
  }
  jobStart(name: string, options: JobStart) {
    return this.#host.jobStart(name, options);
  }
}

/** A run's host, as an `RpcTarget`: the loaded Workflow calls it back over RPC. */
class RunHost extends RpcTarget implements WorkflowHost {
  #host: WorkflowHost;
  constructor(host: WorkflowHost) {
    super();
    this.#host = host;
  }
  server(method: string, args: unknown[]) {
    return this.#host.server(method, args);
  }
  report(report: Parameters<WorkflowHost["report"]>[0]) {
    return this.#host.report(report);
  }
  runtime(method: string, args: unknown[]) {
    return this.#host.runtime(method, args);
  }
}

/** The dynamic worker of a server half: the shared modules its module imports, the module, and a
 * main over the facet entry (`ends`: the host can end a Worker it loaded). */
export function serverCode(
  archive: StoredArchive,
  shared: SharedModulesMap,
  env: Record<string, unknown> = {},
  ends = false,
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
        `import { serverFacet, workflowRunner } from "${FACET_SPECIFIER}";`,
        `export const ${FACET_CLASS} = serverFacet(half, { ends: ${ends} });`,
        `export const ${RUNNER_CLASS} = workflowRunner(half);`,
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

/** Archive `id`@`hash` of `owner`, from the host's store: its manifest and its server half. */
async function readArchive(env: SupervisorEnv, owner: string, id: string, hash: string) {
  if (!env.STORE) throw new Error("This host has no archive store (STORE)");
  const archive = (await env.STORE.getByName(STORE_OBJECT).call("get", [
    owner,
    id,
    hash,
    ["server"],
  ])) as StoredArchive | undefined;
  if (!archive) throw new Error(`No archive ${id}@${hash} in the store`);
  return archive;
}

/** The dynamic worker of code id `codeId`: the same one, with the same env, for the fragment's
 * facets and its Workflows' runs, whichever comes first. */
function serverWorker(
  env: SupervisorEnv,
  exports: SupervisorState["exports"],
  shared: SharedModulesMap,
  codeId: string,
  manifest: ArchiveManifest,
  archive: () => Promise<StoredArchive>,
) {
  if (!env.LOADER) throw new Error("This host has no Worker Loader (LOADER)");
  const worker = env.LOADER.get(codeId, async () => {
    const its = await archive();
    return serverCode(
      its,
      shared,
      declared(manifest).includes("LOADER")
        ? { LOADER: exports.LoaderForward?.({ props: { prefix: codeId } }) }
        : {},
      typeof worker.dispose === "function",
    );
  });
  return worker;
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
  const slot = new FacetSlot(ctx.facets as Facets<FacetStub>, FACET);
  /** The manifests read, by `<owner>/<id>@<archive>`: an archive never changes under its hash. */
  const manifests = new Map<string, ArchiveManifest>();

  const read = async (owner: string, id: string, hash: string) => {
    const archive = await readArchive(env, owner, id, hash);
    manifests.set(`${owner}/${id}@${hash}`, archive.manifest);
    return archive;
  };

  return {
    ...(env.FRAGMENT_WORKFLOW ? { workflows: env.FRAGMENT_WORKFLOW } : {}),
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
      const known = manifest;
      const facet = slot.get(codeId, async () => {
        const worker = serverWorker(
          env,
          ctx.exports,
          shared,
          codeId,
          known,
          async () => pending ?? (await read(owner, fragmentId, archive)),
        );
        return { class: worker.getDurableObjectClass(FACET_CLASS), id: ctx.id };
      });
      return {
        code: { owner, archive },
        has: (method) => facet.has(method),
        run: (method, args, call, host) => facet.run(method, args, call, new CallHost(host)),
      };
    },
    // the facet's storage goes with it, whichever code it ran
    purge: () => slot.delete(),
    stats: () => slot.stats(),
  };
}

/** The host's one Workflow class (ADR point 6): every instance of every fragment loaded at run
 * time runs through it. `fragmentsOf(env)`: the host's namespace of fragment instances. */
export function fragmentWorkflowClass(
  shared: SharedModulesMap,
  fragmentsOf: (env: never) => Pick<Env["FRAGMENT"], "getByName">,
): new (
  ctx: never,
  env: never,
) => object {
  return class FragmentWorkflow extends WorkflowEntrypoint<SupervisorEnv> {
    async run(event: WorkflowEvent<unknown>, step: WorkflowStep): Promise<unknown> {
      const opened = await openWorkflowEvent(event);
      if (!opened?.code)
        throw new Error(`Instance ${event.instanceId} is not a loaded fragment's Workflow`);
      const { appRuntime, fragment, workflow, code, job } = opened;
      const instance = fragmentsOf(this.env as never).getByName(`${appRuntime}/${fragment}`);
      const host = workflowHost(instance, opened);
      let runner: ReturnType<ReturnType<Loader["get"]>["getEntrypoint"]>;
      try {
        const archive = await readArchive(this.env, code.owner, fragment, code.archive);
        runner = serverWorker(
          this.env,
          (this.ctx as Pick<SupervisorState, "exports">).exports,
          shared,
          codeIdOf(fragment, archive.manifest),
          archive.manifest,
          async () => archive,
        ).getEntrypoint(RUNNER_CLASS);
      } catch (e) {
        // its code is gone (its archive removed from the store after an upgrade): the instance
        // ends, and the job's record says so, as the run itself can't
        if (job) await host.report({ status: "errored", error: String((e as Error)?.message) });
        throw e;
      }
      return runner.run(
        { workflow, appRuntime, ...(job ? { job } : {}), event: opened.event },
        step,
        new RunHost(host),
      );
    }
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
      return this.#entrypoint(id, code, entrypoint).fetch(request);
    }

    /** A call of a method of the entrypoint's own, with `args`: awaited here, so that the
     * functions among them live until it answers. */
    async call(
      id: string,
      code: () => Promise<WorkerCode> | WorkerCode,
      entrypoint: string | undefined,
      method: string,
      args: unknown[],
    ): Promise<unknown> {
      const its = this.#entrypoint(id, code, entrypoint) as unknown as Record<
        string,
        (...args: unknown[]) => Promise<unknown>
      >;
      return await its[method]?.(...args);
    }

    /** Ends the dynamic worker `id` of the same fragment, where the host can. */
    end(id: string): void {
      const { prefix } = (this.ctx as { props: { prefix: string } }).props;
      this.env.LOADER?.get(`${prefix}/${String(id)}`, () => {
        throw new Error("This Worker was ended");
      }).dispose?.();
    }

    #entrypoint(
      id: string,
      code: () => Promise<WorkerCode> | WorkerCode,
      entrypoint: string | undefined,
    ) {
      const loader = this.env.LOADER;
      if (!loader) throw new Error("This host has no Worker Loader (LOADER)");
      const { prefix } = (this.ctx as { props: { prefix: string } }).props;
      return loader.get(`${prefix}/${String(id)}`, () => code()).getEntrypoint(entrypoint);
    }
  };
}
