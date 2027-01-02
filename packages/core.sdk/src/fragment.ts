// PROTOTYPE: the fragment format, typed.
//
// A fragment is ONE plain object (data + functions), no class to inherit, no manifest files:
//
//   export default defineFragment({
//     id: "org.statewalker.markdown", version: "1.0.0",
//     settings: { theme: "plain" },             // defaults, read as "<id>/<key>"
//     requires: [FileContent],                  // tokens it uses from other fragments (their api.ts)
//     server,                                   // runs in the fragment instance (its own DO)
//     contributes: (f) => [                     // run in the app runtime
//       provide(Outline, { level: "resource", mime: ["text/markdown"], create: (r) => … }),
//       command(SaveMarkdown, async ({ workspace }, { uri, text }) => …),
//     ],
//   });
//
// Types flow through tokens (tokens.ts): `provide(Outline, …)` must create an `OutlineApi`;
// `command(SaveMarkdown, …)` gets `{ uri, text }` and must reply with what the token says;
// `f.server.read(spec, path)` has the parameters and result of the server method `read`;
// `f.setting(handle, "theme")` accepts only the fragment's own setting keys.
//
// Replaces (docs/platform-notes.md §2): the `AppFragment` class of platform.md; kernel-legacy.core's FragmentModule
// `init(ctx)` + `ctx.adapters.register` + contribution snapshots + lazy stand-ins
// (packages/kernel-legacy.core/src/app-runtime-object.ts); `serveFragment` + one DO class per fragment;
// fragment.jsonc + fragment.<aspect>.jsonc manifests (ADR 2026-11-18-fragment-manifest-and-extension-points).

import type { FilesApi } from "@statewalker/webrun-files";
import type { Adaptable, Level } from "./adaptable.js";
import { type BigFiles, type BigFilesBucket, bigFilesIn } from "./big-files.js";
import { type Call, type Calls, callOf, commandsOf } from "./calls.js";
import { type ApplicationPlace, checkPlaces, type LayoutView } from "./catalog.js";
import { type Failed, fail, fillParams, isChangeEvent, isFailed } from "./errors.js";
import { checkInstanceKey } from "./instances.js";
import type { ServerJobs } from "./jobs.js";
import type { JsonSchema } from "./json-schema.js";
import {
  HTTP_METHODS,
  httpShape,
  isHttpPath,
  isId,
  MAX_TOOL_NAME,
  ownsKey,
  TOOL_EXPOSURES,
  toolName,
} from "./keys.js";
import { type ObjectDeclaration, type ObjectNamespace, objectBindingOf } from "./objects.js";
import type { Registry } from "./registry.js";
import {
  Access,
  type CallerOptions,
  type CallPlace,
  type ResourceAccess,
  type RuntimeApi,
  Settings,
  Texts,
  Views,
  type ViewsApi,
} from "./runtime-api.js";
import { type ShippedFetcher, type ShippedFiles, shippedFiles } from "./shipped.js";
import { checkStateDeclaration, type State, type StateDeclaration } from "./state.js";
import type { FilesSpec } from "./storage.js";
import type {
  AdapterToken,
  ArgsOf,
  ChangeToken,
  CommandAccess,
  CommandLabels,
  CommandToken,
  ErrorsOf,
  HttpRoute,
  ResultOf,
  Token,
  View,
  ViewToken,
} from "./tokens.js";
import { isTag, labelsOf } from "./tokens.js";
import type {
  ActionContext,
  ChangeFilter,
  SlotFilling,
  ViewChange,
  View as ViewObject,
  ViewTarget,
  ViewType,
} from "./views.js";
import {
  type ServerWorkflows,
  scopedWorkflow,
  type Workflow,
  type WorkflowClass,
  type WorkflowDeclaration,
  WorkflowEntrypoint,
  type WorkflowEnv,
  type WorkflowEvent,
  type WorkflowStep,
  workflowBindingOf,
  workflowNameIn,
} from "./workflows.js";
import type { Mount, Project, Resource, Workspace } from "./workspace.js";

// ---- the server half ----------------------------------------------------------------------------

/** Who an instance call is for, set by the host on a link only it can route (statewalker-root#722):
 * the app runtime, and, when the call acts for a caller (`f.for(scope.caller)`), the principal
 * the runtime verified and their role there. Cloneable; never a token. */
export interface Envelope {
  appRuntime: string;
  /** The caller's user; absent for the runtime's own work. */
  principal?: string;
  /** The caller's teams, as their token names them, and the key they signed in with
   * (`key:<public key>`). */
  teams?: string[];
  role?: "owner" | "editor" | "viewer";
  /** The agent acting for the principal, when its token was narrowed for one
   * (statewalker/statewalker-root#858): path rules for agents hold for it. */
  agent?: string;
}

/** A fragment's default path rule (statewalker/statewalker-root#858): `path` a resource URI or a
 * glob over URIs, as an owner's rule (core.sdk/access `PathRule`). A runtime holds the defaults of its
 * fragments under its owner's rules: they only narrow, and an owner's rule of the same audience
 * (for agents, or not) that matches sets them aside. */
export interface DefaultPathRule {
  path: string;
  mode: "hidden" | "read" | "write";
  role?: "owner" | "editor" | "viewer";
  /** For agents only (a caller whose token was narrowed for an agent). */
  agent?: true;
}

/** The instance's SQLite storage (its Durable Object's `ctx.storage` on every host: workerd and
 * Cloudflare natively, CellB on sqlite-wasm, the Node host on node:sqlite): `exec` runs one
 * statement, `transaction` runs a closure atomically (DO SQLite refuses `BEGIN`). The shape
 * `@statewalker/db-sqlite-do`'s `newDoSqliteDb` takes. */
export interface SqlStorage {
  sql: { exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] } };
  transaction<T>(closure: () => Promise<T>): Promise<T>;
}

// ---- host bindings ------------------------------------------------------------------------------
//
// What a fragment's server half asks of its host beyond the context every instance gets
// (statewalker-platform#413): the fragment declares it in `bindings`, and its server methods reach
// it in `ServerContext` under the same name. A host that has it gives it to the fragments that
// declare it, and to no other; a host that does not leaves it undefined, and the fragment says
// what it cannot do there. The Cloudflare deployment binds it only on the Worker of a fragment
// that declares it (core.host.workerd `cloudflareConfig`).
//
//   bindings: { loader: true }                     -> ctx.loader         (a Worker Loader)
//   bindings: { workflows: [{ name, class }] }     -> workflowOf(ctx, class) (a Workflow per class,
//                                                     its instances scoped to the app runtime;
//                                                     workflows.ts, statewalker-root#879)
//   bindings: { objects: [{ name, module, export }] } -> ctx.objects.<name> (a Durable Object
//                                                     namespace per class; objects.ts,
//                                                     statewalker-root#940)
//   bindings: { shipped: true }                    -> ctx.shipped        (files the application
//                                                     ships for the server half: shipped.ts)
//   bindings: { bigFiles: true }                   -> ctx.bigFiles       (the fragment's big files
//                                                     on this host: big-files.ts)

/** One module of a loaded Worker (workerd's `WorkerCode.modules`): ES module source, or an entry
 * of another kind (`{ wasm: bytes }`, `{ text }`, `{ json }`, `{ cjs }`). */
export type WorkerModule =
  | string
  | { js?: string; cjs?: string; text?: string; json?: unknown; wasm?: BufferSource };

/** The code of a Worker a Worker Loader loads (workerd's `WorkerCode`). `env` is all it reaches of
 * its loader: nothing when absent. `globalOutbound: null` takes its network away. */
export interface WorkerCode {
  compatibilityDate?: string;
  compatibilityFlags?: string[];
  mainModule: string;
  modules: Record<string, WorkerModule>;
  env?: Record<string, unknown>;
  globalOutbound?: unknown;
  /** How long one request may compute, on a host that limits it (Cloudflare). */
  limits?: { cpuMs?: number };
}

/** A Worker Loader (workerd's `worker_loaders`, Cloudflare's Worker Loader, CellB's): Workers
 * loaded from code at run time, each in an isolate of its own, cached by id (`code` runs only
 * when `id` is not loaded yet). */
export interface WorkerLoader {
  get(
    id: string,
    code: () => WorkerCode | Promise<WorkerCode>,
  ): {
    getEntrypoint(name?: string): {
      fetch(input: string | Request, init?: RequestInit): Promise<Response>;
    };
    /** A Durable Object class that its module exports, to run in one of `ctx.facets`, which reads
     * `props` as its `ctx.props`. */
    getDurableObjectClass?(name: string, options?: { props?: unknown }): unknown;
    /** Ends the Worker at once, whatever it does: its calls fail, and the next `get(id)` loads its
     * code anew. Absent where the host ends none (workerd, Cloudflare). In a browser tab, loaded
     * code shares the host's thread: code that never yields can't be ended there. */
    dispose?(): void;
  };
}

/** The Durable Objects that run inside an instance, each with a SQLite storage of its own beside the
 * instance's (workerd's, Cloudflare's and CellB's `ctx.facets`): what runs the Durable Object classes
 * of a Worker the fragment loaded. A facet keeps its storage by its name, whatever code it runs. It
 * can set no alarm: the instance does (`ctx.alarm`). */
export interface InstanceFacets {
  /** The facet `name`, started with `start` unless it runs already: its stub. */
  get(name: string, start: () => Promise<{ class: unknown; id?: unknown }>): unknown;
  /** Ends it, its storage kept: the next `get` starts it, on other code if need be. */
  abort(name: string, reason: unknown): void;
  /** Ends it and erases its storage. */
  delete?(name: string): void | Promise<void>;
}

/** The host bindings a fragment declares (`Fragment.bindings`). */
export interface BindingDeclarations {
  /** A Worker Loader, as `ctx.loader`. `"own"`: for nothing but code that the fragment ships, which
   * runs for everybody. `true`: for code that people wrote or chose too, which a host runs only for
   * those it trusts. */
  loader?: true | "own";
  /** Workflows, each `{ name, class }` (a `WorkflowEntrypoint` exported from the server module),
   * reached by value as `workflowOf(ctx, class)` (workflows.ts). */
  workflows?: readonly WorkflowDeclaration[];
  /** Durable Object classes, each by its module and export, as `ctx.objects.<name>`
   * (objects.ts). */
  objects?: readonly ObjectDeclaration[];
  /** The files the application ships for its server half (its folder `shipped/<fragment id>/`), as
   * `ctx.shipped` (shipped.ts). */
  shipped?: true;
  /** A store for files too big for the instance, shared by every app runtime of the host, as
   * `ctx.bigFiles` and a Workflow's `this.env.bigFiles` (big-files.ts). */
  bigFiles?: true;
}

/** What a host has of the bindings fragments may declare, by name. */
export interface HostBindings {
  loader?: WorkerLoader;
  /** The facets of the instance's Durable Object, for a fragment that has the loader. */
  facets?: InstanceFacets;
  /** The catalog's Workflows, by their binding (`workflowBindingOf`). */
  workflows?: Readonly<Record<string, Workflow>>;
  /** The catalog's Durable Object namespaces, by their binding (`objectBindingOf`). */
  objects?: Readonly<Record<string, ObjectNamespace>>;
  /** The application's `shipped/` folder, each fragment's files under its id. */
  shipped?: ShippedFetcher;
  /** The host's bucket of big files, each fragment's under its id. */
  bigFiles?: BigFilesBucket;
}

/** What a server method's context holds of the host's bindings. */
type BoundContext = Pick<
  ServerContext,
  "loader" | "facets" | "workflows" | "objects" | "shipped" | "bigFiles"
>;

/** `fragment`'s big files in the host's bucket, when it declares them and the host has one. */
export const fragmentBigFiles = (
  fragment: { id?: string; bindings?: BindingDeclarations } | undefined,
  bucket: BigFilesBucket | undefined,
): BigFiles | undefined =>
  fragment?.id && fragment.bindings?.bigFiles && bucket
    ? bigFilesIn(bucket, fragment.id)
    : undefined;

/** The host's bindings that `fragment` declares, by name: what its server methods' context holds
 * of them when app runtime `appRuntime` calls. A host's cell spreads this into each call's
 * `ServerContext`. */
export function bindingsOf(
  fragment: { id?: string; bindings?: BindingDeclarations } | undefined,
  host: HostBindings | undefined,
  appRuntime?: string,
  creating?: (workflow: string, ids: string[]) => void,
): BoundContext {
  const out: BoundContext = {};
  if (fragment?.bindings?.loader && host?.loader) {
    out.loader = host.loader;
    if (host.facets) out.facets = host.facets;
  }
  const id = fragment?.id;
  if (id && fragment?.bindings?.shipped && host?.shipped)
    out.shipped = shippedFiles(host.shipped, id);
  const bigFiles = fragmentBigFiles(fragment, host?.bigFiles);
  if (bigFiles) out.bigFiles = bigFiles;
  const bound = (name: string) => (id ? host?.workflows?.[workflowBindingOf(id, name)] : undefined);
  if (id && appRuntime !== undefined && fragment?.bindings?.workflows?.some((w) => bound(w.name)))
    out.workflows = {
      of(workflow) {
        const name = workflowNameIn(fragment, workflow);
        const binding = bound(name);
        if (!binding) throw new Error(`"${id}": this host runs no Workflow "${name}"`);
        return scopedWorkflow(binding, appRuntime, id, name, {
          ...(creating ? { creating: (ids: string[]) => creating(name, ids) } : {}),
        }) as never;
      },
    };
  const objects: Record<string, ObjectNamespace> = {};
  if (fragment?.id)
    for (const o of fragment.bindings?.objects ?? []) {
      const binding = host?.objects?.[objectBindingOf(fragment.id, o.name)];
      if (binding) objects[o.name] = binding;
    }
  if (Object.keys(objects).length) out.objects = objects;
  return out;
}

/** What somebody is to the host: a `keeper` of it (in an application that a keeper owns; the owner,
 * where nobody keeps the host, as in a browser tab), a `person` whom a keeper let in, or a
 * `visitor` who came by themselves and whom no keeper trusts yet. */
export type Standing = "keeper" | "person" | "visitor";

/** What a server method gets first: the instance's own storage and the host's files backends.
 * `D`: the server part's stored state, as declared (`defineServer(methods, { state })`), which
 * types `state`. */
// biome-ignore lint/complexity/noBannedTypes: no state declared, no key to read
export interface ServerContext<D = {}> {
  /** The host's Worker Loader, when the fragment declares `bindings: { loader: true }` and the
   * host has one (workerd's and Cloudflare's `worker_loaders`, CellB's); undefined otherwise. */
  loader?: WorkerLoader;
  /** The Durable Objects that run inside this instance, on code its loader loaded. With the loader
   * only; undefined for a fragment installed at run time, whose instance is a facet itself. */
  facets?: InstanceFacets;
  /** The fragment's Workflows, reached by value with `workflowOf(ctx, Flow)` (the class or
   * `workflow(fn)` its server part declares), each with Cloudflare's instance API, its instance
   * ids this app runtime's own; undefined where the host runs none. */
  workflows?: ServerWorkflows;
  /** The fragment's Durable Object namespaces, by the names it declares (`bindings.objects`);
   * undefined where the host runs no Worker of the application (plain Node). */
  objects?: Readonly<Record<string, ObjectNamespace>>;
  /** The files the application ships for the fragment's server half, when it declares `bindings:
   * { shipped: true }` and the host has them; undefined otherwise. An application may ship none:
   * a file is then undefined too. The same object on every call, of every instance in an isolate:
   * a cache of what is made of the files is keyed by it. */
  shipped?: ShippedFiles;
  /** The fragment's big files on this host, when it declares `bindings: { bigFiles: true }` and the
   * host has a store for them; undefined otherwise, as for a fragment installed at run time. They
   * are the same for every app runtime and every user: the fragment decides who may do what. */
  bigFiles?: BigFiles;
  /** What the caller, or the app runtime's owner for its own work, is to the host: for what is the
   * host's and not one application's, such as `bigFiles`. Undefined for a fragment installed at run
   * time. */
  standing?(): Promise<Standing>;
  /** The fragment's Workflows started as the platform's jobs (jobs.ts): recorded in the app
   * runtime's job index as the call's principal's (and agent's), followed and cancelled through
   * the `Jobs` adapter; undefined where `workflows` is. */
  jobs?: ServerJobs;
  /** The server part's stored state, typed as it declares it (`defineServer(methods, { state })`,
   * state.ts): `get`, `put` (checked), `delete`, `map(name)` for a family of keys. The same
   * declaration holds for the main instance and every keyed one, each with its own values. */
  state: State<D>;
  /** Counts what the fragment used of the services that cost by use, beside what the host counts by
   * itself (requests, storage, rows): shown to the application's owner. Absent where nothing is
   * counted. */
  used?(counts: { modelTokens?: number }): void;
  /** The instance's SQLite storage, for tables of the fragment's own (a search index,
   * statewalker/statewalker-root#862). Its tables are the instance's: they survive its sleep, and
   * its purge drops them with its stored state. The `kv` table (where `state` lives) and those of
   * `sqlite` files storages are not the fragment's to touch. */
  storage: SqlStorage;
  /** The app runtime that called. */
  appRuntime: string;
  /** This instance's key: undefined in the fragment's main instance, the key in one of its keyed
   * instances (`instances`, instances.ts). */
  key?: string;
  /** The fragment's own instances in this app runtime (keyed fragment instances, instances.ts):
   * the main one and one per key, each with the fragment's server methods, called with this call's
   * envelope. A keyed instance is registered in the main one on its first call. */
  instances: ServerInstances;
  /** Who the call is for. */
  envelope: Envelope;
  /** The runtime's batched `access/check`: what the envelope's principal may do at each URI
   * (`hidden` for one they may not read). An instance holding data derived from resources (an
   * index, a task list) drops what is `hidden` before answering; the runtime drops it again from
   * what reaches the caller. Without a principal everything is the runtime's, so allowed. */
  access: { check(uris: readonly string[]): Promise<Record<string, ResourceAccess>> };
  /** A FilesApi from the host's backends, opened once per spec while the instance is awake. */
  files(spec: FilesSpec): Promise<FilesApi>;
  /** Opens `spec` anew: what `files(spec)` kept is dropped, so a storage that was out of reach, or
   * whose connection went stale, is connected again (statewalker/statewalker-root#1135). */
  reopen(spec: FilesSpec): Promise<FilesApi>;
  /** The instance's one alarm (its Durable Object's, statewalker/statewalker-root#785): when `at`
   * (ms) comes, the host wakes the instance, evicted or not, and calls the fragment's server method
   * `alarm` (`ALARM`) as the runtime's own work. A later `set` replaces it; `delete` clears it. */
  alarm: { set(at: number): void; delete(): void };
  /** Sends an event to the app runtime that called: the fragment's runtime half hears it through
   * `f.on` (`FragmentLink`). For what the instance learns by itself, between calls (a watcher of
   * its storage). Cloneable; delivered at most once, never to another runtime. */
  emit(event: unknown): void;
  /** Asks the app runtime that called: its runtime half's answer (`f.answer`, the runtime's
   * internal `objectCall`), as the fragment's Durable Object classes ask it
   * (statewalker/statewalker-root#942). Arguments and answer are cloneable. */
  ask(op: string, args?: unknown[]): Promise<unknown>;
  /** Watches a storage the host opened (`files(spec)`) for changes made outside the runtime: the
   * host's watcher for its backend (`fs.watch` on Node, `FileSystemObserver` in a browser) calls
   * `onChange` with the changed paths ("/docs/a.md"), batched. Undefined when the host has no
   * watcher for that backend (the caller then scans). Stops when the returned function runs. */
  watch(spec: FilesSpec, onChange: (paths: string[]) => void): Promise<(() => void) | undefined>;
}

/** A fragment's own instances, as its server methods reach them (`ServerContext.instances`).
 * `S`: the fragment's server methods, for typed calls (`ctx.instances as ServerInstances<S>`). */
export interface ServerInstances<S = ServerMethods> {
  /** The fragment's main instance. */
  main: Remote<S>;
  /** The instance keyed `key` (`isInstanceKey`), created on its first call. */
  get(key: string): Remote<S>;
  /** The keys of the instances the main one registered, sorted. */
  keys(): Promise<string[]>;
  /** Deletes the instance keyed `key`: everything it stores, and its registration. */
  delete(key: string): Promise<void>;
}

/**
 * The fragment's own instances (`ctx.instances`), typed by its server methods `S`: each instance's
 * methods are `Remote<S>`, so a call needs neither `?.` nor a cast on its result. A type only (the
 * same object at run time): `S` must be the server methods of the fragment `ctx` belongs to, as
 * every instance of a fragment has the same methods (ADR keyed-fragment-instances). Give `S` as
 * the type of the fragment's `defineServer(...)` value; a method whose body reaches a keyed
 * instance declares its return type, so that type does not depend on itself.
 *
 * @example
 *   export const runInstance = (ctx: ServerContext, run: string) =>
 *     instancesOf<typeof server>(ctx).get(run);
 *   await runInstance(ctx, run).settle(run); // typed: (run: string) => Promise<void>
 */
export const instancesOf = <S extends ServerMethods>(ctx: {
  instances: ServerInstances;
}): ServerInstances<S> => ctx.instances as unknown as ServerInstances<S>;

/** The server method a fragment instance's alarm calls (`ServerContext.alarm`). */
export const ALARM = "alarm";

// biome-ignore lint/suspicious/noExplicitAny: a method's own parameters (its context's state too) are checked where it is written
export type ServerMethods = Record<string, (ctx: ServerContext<any>, ...args: any[]) => unknown>;

/** The server methods as the app runtime calls them: no context, always async, through RPC. */
export type Remote<S> = {
  // biome-ignore lint/suspicious/noExplicitAny: whatever state the methods' context declares
  [K in keyof S]: S[K] extends (ctx: ServerContext<any>, ...args: infer A) => infer R
    ? (...args: A) => Promise<Awaited<R>>
    : never;
};

/** The server methods that give gateway interface `Api` (prototype P1, H4): each of `Api`'s
 * methods with the server context first, answering its result or a promise of it; other methods
 * (`alarm`, `fetch`, keyed instances') allowed, their context typed the same. `D`: the server
 * part's stored state (`typeof state`, given to `defineServer` too), which types `ctx.state`.
 * `methods satisfies ServerOf<GreeterApi, typeof state>` checks the server part against the
 * contract in `api.ts`, which imports nothing from it. */
// biome-ignore lint/complexity/noBannedTypes: no state declared
export type ServerOf<Api, D = {}> = Record<
  string,
  // biome-ignore lint/suspicious/noExplicitAny: a method's own parameters are checked where it is written
  (ctx: ServerContext<D>, ...args: any[]) => unknown
> & {
  [K in keyof Api]: Api[K] extends (...args: infer A) => Promise<infer R>
    ? (ctx: ServerContext<D>, ...args: A) => R | Promise<R>
    : never;
};

/** A property no remote answers: `then` (so awaiting a remote calls nothing) and symbols. */
const isNoMethod = (method: string | symbol): boolean =>
  typeof method === "symbol" || method === "then";

/**
 * A request forwarded to a fragment's server half (statewalker/statewalker-root#834; #813): the
 * edge serves `/runtimes/<user>/<name>/fragments/<id>/<path>` by calling server method `fetch`
 * of fragment `<id>`'s instance with it, once the runtime authorized the caller (read for a GET
 * or a HEAD, write otherwise) and set the call's envelope for them. Plain data, cloneable: never
 * the caller's token (no `Authorization`, no `Cookie`).
 */
export interface ForwardedRequest {
  method: string;
  /** The path after `fragments/<id>/`, as the request spelled it (URI-encoded segments). */
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body?: Uint8Array;
}

/** What a server half's `fetch` answers: the response's status (200), headers and body. */
export interface ForwardedResponse {
  status?: number;
  headers?: Record<string, string>;
  body?: Uint8Array | string;
}

/** A server half's `fetch`: the server method the forwarded requests reach. */
export type ServerFetch = (
  ctx: ServerContext,
  request: ForwardedRequest,
) => ForwardedResponse | Promise<ForwardedResponse>;

/** Where `defineServer` keeps the server part's Workflows (read by `defineFragment`). */
const WORKFLOWS = Symbol.for("statewalker.core.sdk.workflows");
/** Where `defineServer` keeps the server part's stored state (`stateDeclarationOf`). */
const STATE = Symbol.for("statewalker.core.sdk.state");

/** The stored state a server part declares (`defineServer(methods, { state })`): what the host
 * opens as its methods' `ctx.state`, and what tooling reads (never `api.ts` nor the manifest:
 * stored state is the server part's own). Undefined when it declares none. */
export const stateDeclarationOf = (server: unknown): StateDeclaration | undefined =>
  (server as { [STATE]?: StateDeclaration } | undefined)?.[STATE];

/**
 * The server part: its methods, run in the fragment's instance (its Durable Object), their
 * context typed; returned unchanged. `workflows`: its Workflows by name (ADR
 * fragment-declaration-api, point 4: Workflows only in the server part), each a Workflow class or
 * the shorter `workflow(fn)`; the fragment's `bindings.workflows` are derived from them.
 * `state`: its stored state, each key's schema (`s.*`) or a family of keys (`s.map`), which the
 * methods reach as `ctx.state` (state.ts); type the methods with the same declaration
 * (`ServerOf<Api, typeof state>`).
 *
 * @example
 *   const state = { count: s.integer({ default: 0 }) };
 *   const methods = {
 *     count: ({ state }) => state.get("count"),
 *     add: ({ state }, n: number) => state.put("count", state.get("count") + n),
 *   } satisfies ServerOf<TallyApi, typeof state>;
 *   export const server = defineServer(methods, { state });
 */
// biome-ignore lint/complexity/noBannedTypes: no state declared
export function defineServer<S extends ServerMethods, const D extends StateDeclaration = {}>(
  server: S,
  o: { workflows?: Readonly<Record<string, WorkflowClass>>; state?: D } = {},
): S {
  if (o.workflows)
    Object.defineProperty(server, WORKFLOWS, { value: o.workflows, configurable: true });
  if (o.state) {
    checkStateDeclaration(o.state);
    Object.defineProperty(server, STATE, {
      value: Object.freeze({ ...o.state }),
      configurable: true,
    });
  }
  return server;
}

/** What the shorter form of a Workflow gets (`workflow(fn)`). */
export interface WorkflowRun<P, S> {
  payload: Readonly<P>;
  step: WorkflowStep;
  /** Its server part's methods, typed, on its app runtime's instance (`env.server`). */
  server: Remote<S>;
  /** The platform's job, when it was started as one (`ctx.jobs`). */
  job: WorkflowEnv["job"];
  event: WorkflowEvent<P>;
}

/** A Workflow as a value (`workflow(fn)`, or a `WorkflowEntrypoint` class): `P` its params, `O`
 * its result. Code names it by this value: `ctx.jobs.start(flow, …)`, `workflowOf(ctx, flow)`. */
export type WorkflowHandle<P = unknown, O = unknown> = abstract new (
  ctx: unknown,
  env: WorkflowEnv,
) => { run(event: WorkflowEvent<P>, step: WorkflowStep): Promise<O> };

/**
 * The shorter form of a Workflow (ADR point 4): a function of its payload, its steps and its
 * server part's methods, typed (`server.greet(name)`, not `env.server("greet", name)`). Its params
 * `P`, its server methods `S` and its result `O` are inferred from the function: type its argument
 * as `WorkflowRun<P, S>`, and the handle carries the result, so `status().output` is typed.
 *
 * @example
 *   const greetLater = workflow(async ({ payload, step, server }: WorkflowRun<Params, ServerOf<Api>>) =>
 *     ({ count: await step.do("greet", () => server.greet(payload.name)) }));
 *   // WorkflowHandle<Params, { count: number }>
 */
export function workflow<P, S extends ServerMethods = ServerMethods, O = unknown>(
  run: (o: WorkflowRun<P, S>) => Promise<O>,
): WorkflowHandle<P, O> {
  return class extends WorkflowEntrypoint<P> {
    async run(event: WorkflowEvent<P>, step: WorkflowStep): Promise<O> {
      const env = this.env;
      const server = new Proxy({} as Remote<S>, {
        get: (_, method) =>
          isNoMethod(method)
            ? undefined
            : (...args: unknown[]) => env.server(String(method), ...args),
      });
      return run({ payload: event.payload, step, server, job: env.job, event });
    }
  };
}

// ---- the runtime half -----------------------------------------------------------------------------

export type SettingValues = Record<string, unknown>;

/** What a fragment's `start` gets besides its `Ctx`: its id and the events its instance sends.
 * The server part is reached only through the fragment's adapter (`ctx.get(Token)`, ADR
 * fragment-declaration-api); its answer to its objects' calls back is `Fragment.answer`. */
export interface FragmentLink {
  id: string;
  /** Hears the events the fragment's instance sends (`ServerContext.emit`) while this runtime is
   * assembled; returns the function that stops it. */
  on(listener: (event: unknown) => void): () => void;
}

/** The job a runtime step serves (`Fragment.steps`): its id, and who started it ("" for the
 * runtime's own work) and for which agent. */
export interface StepJob {
  id: string;
  starter: string;
  agent?: string;
}

/** What a runtime step runs against: a command's scope for the job's starter (`caller`, none
 * for a job of the runtime's own), and its job. */
export interface StepScope extends CommandScope {
  job: StepJob;
}

/** A fragment's runtime steps (`Fragment.steps`): arguments and results must be cloneable. */
// biome-ignore lint/suspicious/noExplicitAny: a step's own parameters are checked where it is written
export type StepMethods = Record<string, (scope: StepScope, ...args: any[]) => unknown>;

/** What a command runs against. */
export interface CommandScope {
  workspace: Workspace;
  runtime: RuntimeApi;
  /** The caller's Biscuit token, when a caller started this call (the runtime's entry, a view
   * connection's action): what a protected operation authorizes (a user-scope setting writes
   * the profile only under its owner's token). Server-side only: never put it in a view object,
   * a reply, an event or a log. A command it runs gets the same caller. */
  caller?: string;
  /** Asks the caller's person, in band, when the caller answers that way (an MCP client's input
   * requests, ADR agent-and-ui-protocols 9): a command that asks its person (`ask-user`, an
   * approval under Ask) asks here when present, else on the page (the Workbench). A command it
   * runs asks the same caller. The runtime may answer by running the call again from the start
   * (MCP's multi-round-trip requests are stateless), so a command asks before it acts. */
  ask?: AskCaller;
  /** The page the call came from: the id its connection to the view hub claimed, when a view's
   * action started it; a command it runs gets the same. What opens a view shows it there. */
  page?: string;
  /** Where the call was asked to show its result (`runtime.run(Command, args, { target })`): a slot
   * of a view, or a place on the page. The views it opens go there by themselves
   * (`ctx.get(Views).open`), and a command it runs gets the same; read it only to show less in a
   * slot, say. */
  target?: ViewTarget;
  /** What the call is embedded in (`CallPlace.within`): the runtime's own. */
  within?: unknown;
  /** The call came as a tool's (MCP), whatever token its client holds: an agent's act, never its
   * person's own (`byAgent`). A command it runs gets the same. */
  tool?: true;
}

/** Whether an agent acts here, and not the person themselves: the caller's token is an agent's, or
 * the call came as a tool's. A command that takes a person's own act for their yes asks first when
 * this is true. */
export const byAgent = (scope: Pick<CommandScope, "caller" | "tool" | "runtime">): boolean =>
  !!scope.tool || (!!scope.caller && !!scope.runtime.principal({ caller: scope.caller }).agent);

/** A question for the caller's person: `fields` names the text answers asked for; none asks to
 * accept or decline (an approval). */
export interface Question {
  title: string;
  message: string;
  fields?: string[];
}

/** The person's answer: accepted, with a value per field; or declined (a dismissal too). */
export type QuestionAnswer =
  | { accepted: true; values: Record<string, string> }
  | { accepted: false };

/** How a call asks its caller (`CommandScope.ask`). */
export type AskCaller = (question: Question) => Promise<QuestionAnswer>;

/**
 * What a command's handler, a view's `load` and a view's action get (ADR
 * fragment-declaration-api): the command scope, adapters bound to the call's caller, and the
 * fragment's texts. A view's `load` has no caller (one view object serves every connection); an
 * action has its connection's.
 */
export interface Ctx extends CommandScope {
  /** An adapter acting as this call's caller: the fragment's own or another fragment's (the
   * caller crosses fragments). A provider of the old form (`provide`) gives what it gives
   * everyone. Throws when nothing provides it. */
  get<T>(token: AdapterToken<T>): T;
  /** The fragment's text `key` in the interface language (system.l10n), `english` by default,
   * `{name}` filled from `params`. */
  t(key: string, english: string, params?: Record<string, unknown>): Promise<string>;
  /** A setting of this fragment (`<id>/<key>`), through the workspace's scope chain (prototype
   * P1): what `f.setting(handle, key)` read, with no link. */
  setting<T = unknown>(key: string): Promise<T>;
  /** A command as a function, run as this call's caller (prototype P5): `await
   * ctx.command(Greet)({ name })`, the same path as `ctx.runtime.run(Greet, { name })`. Any
   * fragment's token: only the token is needed, never the fragment's code. */
  command<K extends AnyCommandToken>(token: K): Call<K>;
  /** An api module's commands as functions, by name (`ctx.commands(HelloApi).greet({ name })`),
   * run as this call's caller. */
  commands<Api extends object>(api: Api): Calls<Api>;
}

/** What an adapter's factory gets (`adapter(Token, (f) => impl)`): the fragment's server part,
 * acting as the caller the adapter was created for; acting as the runtime only when asked. */
export interface AdapterLink<S = ServerMethods, St extends SettingValues = SettingValues> {
  id: string;
  workspace: Workspace;
  /** The caller the adapter acts for; undefined when it acts as the runtime (a view's `load`, a
   * fragment's `start`). */
  caller?: string;
  /** The server part, as the caller (ADR point 3). */
  server: Remote<S>;
  /** The server part's instance keyed `key` (instances.ts), as the caller. */
  instance(key: string): { server: Remote<S> };
  /** The same, acting as the runtime: an explicit choice. */
  asRuntime(): { server: Remote<S>; instance(key: string): { server: Remote<S> } };
  /** A setting of this fragment, through the workspace's scope chain. */
  setting<K extends keyof St & string>(key: K): Promise<St[K]>;
  /** Announces a typed change: the open views whose type declares it (`on`) reload. */
  publish<T>(change: ChangeToken<T>, payload: T): Promise<void>;
}

/** `scope` acting for `caller`: commands it runs through `runtime.run` act for the same caller,
 * and its mount changes (`runtime.addMount`, …) carry it to the owner's profile. With `ask`, the
 * scope and the commands it runs ask that caller (`CommandScope.ask`); with `page`, they are that
 * page's (`CommandScope.page`); with `at`, they show their results there (`CommandScope.target`). */
export function withCaller(
  scope: CommandScope,
  caller: string | undefined,
  ask?: AskCaller,
  page?: string,
  at: CallPlace = {},
): CommandScope {
  const given = { ...(ask ? { ask } : {}), ...(page ? { page } : {}), ...at };
  if (!caller) {
    if (at.target === undefined && at.within === undefined && !at.tool)
      return { ...scope, ...given };
    // the runtime's own work: its commands keep the place too
    const run = async (command: { id: string }, args: unknown, options?: RunOptions) => {
      const c = scope.workspace.registry.command(command.id);
      if (!c) throw new Error(`No command "${command.id}"`);
      return runAt(scope.workspace, { command: c.id, args }, options, at, (place) =>
        c.run(args, undefined, ask, page, place),
      );
    };
    return { ...scope, ...given, runtime: { ...scope.runtime, run: run as RuntimeApi["run"] } };
  }
  const run = async (
    command: { id: string },
    args: unknown,
    options?: RunOptions,
  ): Promise<unknown> => {
    const c = scope.workspace.registry.command(command.id);
    if (!c) throw new Error(`No command "${command.id}"`);
    // the runtime entry's checks, for a call that does not pass the entry (#345)
    const ws = scope.workspace;
    const access = ws.registry.has(Access.id) ? ws.require(Access) : undefined;
    // its place is checked once the call is allowed
    const go = () =>
      runAt(ws, { command: c.id, args, caller }, options, at, (place) =>
        c.run(args, caller, ask, page, place),
      );
    return access?.run ? access.run(c, args, { caller }, go) : go();
  };
  const { runtime } = scope;
  // a scope made of this one for a caller of its own, a narrowed one, names that one
  const as = <O extends CallerOptions>(o?: O) => ({ ...o, caller: o?.caller ?? caller });
  return {
    ...scope,
    caller,
    ...given,
    runtime: {
      ...runtime,
      run: run as RuntimeApi["run"],
      addMount: (declaration, o) => runtime.addMount(declaration, as(o)),
      updateMount: (name, patch, o) => runtime.updateMount(name, patch, as(o)),
      removeMount: (name, o) => runtime.removeMount(name, as(o)),
      // removed after the next release (statewalker-root#857)
      addProject: (declaration, o) => runtime.addMount(declaration, as(o)),
      updateProject: (name, patch, o) => runtime.updateMount(name, patch, as(o)),
      removeProject: (name, o) => runtime.removeMount(name, as(o)),
      principal: (o) => runtime.principal(as(o)),
      proposeInstall: (ids, o) => runtime.proposeInstall(ids, as(o)),
    },
  };
}

type RunOptions = { target?: ViewTarget };

/** Runs `call`, asked for with `options` by a call at `at`, with `go`: at the target asked for once
 * the hub admits it, else at the running call's own. Undefined when it is not to run. */
export async function runAt<R>(
  workspace: Workspace,
  call: { command: string; args: unknown; caller?: string },
  options: RunOptions | undefined,
  at: CallPlace,
  go: (place: CallPlace) => Promise<R>,
): Promise<R | undefined> {
  const views =
    options?.target && workspace.registry.has(Views.id) ? workspace.require(Views) : undefined;
  if (!options?.target || !views?.admit) return go(at);
  const admitted = await views.admit(options.target, call, at);
  if (!admitted) return undefined;
  const { end, show, ...place } = admitted;
  try {
    // wherever it shows its result, it stays the act of whoever made the running call
    const result = await go(at.tool ? { ...place, tool: true } : place);
    // the call is done: that its answer can't be drawn is no failure of its own
    await show?.(result).catch(() => {});
    return result;
  } finally {
    end?.();
  }
}

export type HandleOf<L extends Level> = L extends "workspace"
  ? Workspace
  : L extends "mount"
    ? Mount
    : L extends "project"
      ? Project
      : Resource;

export interface AdapterContribution {
  kind: "adapter";
  id: string;
  level: Level;
  mime?: readonly string[];
  extensions?: readonly string[];
  title?: string;
  priority?: number;
  view?: string;
  /** Views (names) the handle must offer for this provider to take it. */
  needs?: readonly string[];
  /** A view whose result depends only on its resource: core.sdk caches it. */
  cache?: boolean;
  /** What the provider is, as data (`provide(Token, { facts })`): read with no link and nothing
   * created. */
  facts?: Readonly<Record<string, unknown>>;
  create: (handle: Adaptable) => unknown;
  /** The fragment's own gateway (`adapter(Token, factory)`): created for each caller, its link
   * acting as them. `create` is unused then. */
  factory?: (f: AdapterLink) => unknown;
}

export interface CommandContribution extends CommandLabels {
  kind: "command";
  id: string;
  title?: string;
  access?: CommandAccess;
  expose?: readonly string[];
  embed?: "at-once" | "once-asked";
  embedIn?: string;
  input?: JsonSchema;
  output?: JsonSchema;
  errors?: Readonly<Record<string, JsonSchema>>;
  http?: HttpRoute;
  /** Its menu items (`command(Token, run, { menu })`). */
  menus?: readonly MenuContribution[];
  /** The adapter method it forwards to (`command(Token, via(Adapter, method))`): data for the
   * catalog and the docs; `run` does the forwarding. */
  via?: { readonly adapter: string; readonly method: string };
  /** `scope` is a `Ctx`: core.sdk gives every command one. */
  run: (scope: CommandScope, args: unknown) => Promise<unknown>;
}

/** A kind of view object the runtime may publish (src/views/view-hub.ts). */
export interface ViewTypeContribution extends ViewType {
  kind: "viewType";
}

/** A menu item: a command, shown in a menu (`file`, `edit`, `view`, `help`: the menu bar;
 * `commands`: only the list of every command, Ctrl+P; `system.explorer/context`, `system.explorer/title`, `settings`: the views that name them). */
export interface MenuItem {
  menu: string;
  command: string;
  title: string;
  /** The id of its group in this menu (`menuGroup`): "sharing". Items of one group sit together,
   * apart from the others. A group no one declares comes after the declared ones. Without one, it
   * is in the first group that takes a tag of its command (`MenuGroup.takes`). */
  group?: string;
  /** Lower first within its group (0 by default); then in contribution order. */
  order?: number;
  /** Where a context menu shows it: "file", "folder", "mount" (any of them by default); in the
   * workbench's status bar, the surfaces in front for which it shows (always by default). */
  when?: readonly string[];
  /** In a bar (the workbench's status bar), the end it sits at: "start" by default. */
  align?: "start" | "end";
  /** A key the page binds to it: "F2", "Delete", "Ctrl+N". */
  key?: string;
  /** Fixed arguments; a context menu adds `uri`. */
  args?: Record<string, unknown>;
  /** An icon: one the page draws by name ("folder"), or an asset of the contributing fragment,
   * "asset:<file>", which the runtime turns into its URL in the interface language. */
  icon?: string;
  /** What the page does around the command, which only a page can: "upload" picks files and
   * passes them (`files`), "download" saves the command's `{ name, base64 }`, "copy" writes the
   * command's `text` (else its `uri`) to the clipboard, "reconnect" asks the person first for access
   * to the folder of their computer that the mount of `uri` is, "view" passes the id of the view in front
   * (`view`), and its key works while typing too, "today" passes the day it is for the person
   * (`date`, as "2026-12-25"). A caller with no page runs the command itself. */
  page?: "upload" | "download" | "copy" | "reconnect" | "view" | "today";
  /** It destroys what it acts on (Delete): the page draws it as such. */
  destructive?: boolean;
}

export interface MenuContribution extends MenuItem {
  kind: "menu";
}

/**
 * A group of a menu's items, declared once for the menu; items name it by its id. Ids are dotted
 * paths: "open.storage" is inside "open".
 */
export interface MenuGroup {
  menu: string;
  id: string;
  /** Written over the group, or the submenu's name; without one a line alone sets it apart. */
  title?: string;
  /** Its items open from one entry, its title. A submenu left with one item shows that item. */
  submenu?: boolean;
  /** A submenu's icon: a name of the kit's icons. */
  icon?: string;
  /** Lower first; then in contribution order. */
  order?: number;
  /** Tags: an item that names no group is in this one when its command has one of them, or one
   * under it ("files" takes "files.organize"). */
  takes?: readonly string[];
}

export interface MenuGroupContribution extends MenuGroup {
  kind: "menuGroup";
}

/**
 * A settings group: where settings show in the settings dialog. Ids are dotted paths, "files" the
 * parent of "files.explorer"; a group no one declares shows with its last segment as title.
 */
export interface SettingsGroup {
  id: string;
  title: string;
  description?: string;
  /** Its icon in the settings' list: a name of the kit's icons ("palette"), as a view's. */
  icon?: string;
  /** The part of the settings' list it is in: "options", what everyone sets (appearance, files,
   * editors), or "features", what a fragment adds. Default "features". */
  section?: "options" | "features";
  /** Lower first; then by title. */
  order?: number;
  /** Its settings are kept as the owner's own (`scope: "user"`) and count for everyone here, as the
   * agents' model does: the dialog says so, and not that they are one's own. */
  everyone?: boolean;
  /** A view object the settings dialog shows in this group, below its settings (a table of
   * mounts, say): opened when the dialog loads, drawn as its surface. */
  view?: { id: string; type: string };
}

/** How the settings dialog shows one setting of a fragment's `settings`. */
export interface SettingSpec {
  /** The key in the fragment's `settings` (the full key is "<fragment-id>/<key>"). */
  key: string;
  /** A settings group's id. */
  group: string;
  title: string;
  description?: string;
  type: "boolean" | "string" | "choice";
  /** A choice's values, or a function giving them when the settings dialog loads (the locales the
   * bundles cover, say). Labels are translated as `settings.<key>.choices.<value>`. */
  choices?: readonly Choice[] | ((workspace: Workspace) => Promise<readonly Choice[]>);
  /** `"user"`: it is read from the user's own settings alone, whatever the workspace has. The dialog
   * shows and sets it there, and offers no value for the workspace. */
  scope?: "user";
  /** Lower first within its group; then by contribution order. */
  order?: number;
  /** What an application may lack that the setting needs: `text` says so under its description,
   * while `when` holds. Translated as `settings.<key>.lacks`. */
  lacks?: { text: string; when(workspace: Workspace): Promise<boolean> };
  /** The keys it was stored under before a rename (local, like `key`): a scope with no value
   * under `key` reads the first of them that has one, and the next write there moves it. */
  was?: readonly string[];
}

export interface Choice {
  value: string;
  label: string;
}

/**
 * A message bundle: the texts of one locale for a namespace's keys. The namespace is the
 * contributor's fragment id (a sidecar's: its main fragment's), unless a language pack names
 * another; the owner's texts (the fragment's and its sidecars') always win over a pack's.
 */
export interface MessagesContribution {
  kind: "messages";
  locale: string;
  namespace?: string;
  messages: Readonly<Record<string, string>>;
}

export interface SettingsGroupContribution extends SettingsGroup {
  kind: "settingsGroup";
}

export interface SettingContribution extends SettingSpec {
  kind: "setting";
}

/** What a fragment shows in a slot of other fragments' views (`filling`). */
export interface FillingContribution {
  kind: "filling";
  slot: string;
  command: string;
  title: string;
  order?: number;
  args: (view: Pick<ViewObject, "id" | "type" | "params">, ctx: Ctx) => unknown;
}

export type Contribution =
  | AdapterContribution
  | CommandContribution
  | ViewTypeContribution
  | MenuContribution
  | MenuGroupContribution
  | SettingsGroupContribution
  | SettingContribution
  | MessagesContribution
  | FillingContribution;

/** A menu item that runs `token`. A command's own items go in its declaration
 * (`command(Token, run, { menu })`); `menu` stays for items of other fragments' commands. */
export const menu = <A, R>(
  token: CommandToken<A, R>,
  item: Omit<MenuItem, "command" | "args"> & { args?: Partial<A> },
): MenuContribution => ({ kind: "menu", command: token.id, ...item });

/** A group of a menu's items (several fragments may add items to one group, any may declare it). */
export const menuGroup = (group: MenuGroup): MenuGroupContribution => ({
  kind: "menuGroup",
  ...group,
});

/** Shows what `token`'s command opens or answers in a slot of other fragments' views, as an item is
 * added to another's menu: `slot` is the slot's name in the view types that have it (`BELOW_FILE`,
 * under a file's editor). `args` gives the arguments for one view, from its params, or undefined to
 * show nothing there (its setting is off, it is no file of ours). It runs as whoever reads the view,
 * once they see it: the command reads and declares `embed`. */
export const filling = <A, R>(
  token: CommandToken<A, R>,
  {
    title = token.title,
    ...spec
  }: {
    slot: string;
    /** What is written over it (the command's title, else). */
    title?: string;
    order?: number;
    args: (
      view: Pick<ViewObject, "id" | "type" | "params">,
      ctx: Ctx,
    ) => A | undefined | Promise<A | undefined>;
  },
): FillingContribution => ({
  kind: "filling",
  command: token.id,
  title: title ?? token.id,
  ...spec,
});

/** A settings group (several fragments may add settings to one group, any may declare it). */
export const settingsGroup = (group: SettingsGroup): SettingsGroupContribution => ({
  kind: "settingsGroup",
  ...group,
});

/** A setting the settings dialog shows; `key` is one of the fragment's own `settings`. */
export const setting = <St extends SettingValues = SettingValues>(
  spec: SettingSpec & { key: keyof St & string },
): SettingContribution => ({ kind: "setting", ...spec });

/** A message bundle (fragments/system.l10n/api.ts lists the keys the chrome derives). */
export const messages = (
  locale: string,
  texts: Readonly<Record<string, string>>,
  namespace?: string,
): MessagesContribution => ({ kind: "messages", locale, messages: texts, namespace });

/** A view type as a fragment declares it: its `load` and actions get a `Ctx` (`load` none of a
 * caller, an action its connection's), its tab's `title` and `icon` (an A2UI-only fragment then
 * needs no client half), and the typed changes that reload its open objects (`on`). */
export type ViewDeclaration = Omit<ViewType, "load" | "actions" | "on"> & {
  /** Its tab's title in English, translated as `views.<the type's local name>`; the view's data
   * gets it as `title`. */
  title?: string;
  icon?: string;
  /** The typed changes that reload its open objects: no `Views.reload` by hand. A token reloads
   * every one; `changeWhen(Token, filter)` the ones its filter picks. */
  // biome-ignore lint/suspicious/noExplicitAny: each filter takes its own change's payload
  on?: readonly (ChangeToken<unknown> | ChangeWhen<any>)[];
  load?: (object: ViewObject, ctx: Ctx) => void | Promise<void>;
  actions?: Readonly<Record<string, (context: ActionContext & { ctx: Ctx }) => Promise<void>>>;
};

/** A typed change that reloads only the open objects `when` picks (`ViewDeclaration.on`). */
export interface ChangeWhen<P> {
  readonly change: ChangeToken<P>;
  readonly when: ChangeFilter<P>;
}

/** `Token`'s change reloads only the open objects `when` picks, from its payload and each one's
 * params: `on: [changeWhen(RunsChanged, (p, params) => !p.run || p.run === params.run)]`. */
export const changeWhen = <P>(change: ChangeToken<P>, when: ChangeFilter<P>): ChangeWhen<P> => ({
  change,
  when,
});

/** A view object type: how its objects load, draw and act. */
export const viewType = ({ on, ...type }: ViewDeclaration): ViewTypeContribution =>
  ({
    kind: "viewType",
    ...type,
    ...(on
      ? {
          on: on.map(
            (c): ViewChange =>
              "change" in c ? { change: c.change.id, when: c.when as ChangeFilter } : c.id,
          ),
        }
      : {}),
  }) as ViewTypeContribution;

/** The type of the view that shows what command `id` answers (`resultView`). */
export const resultType = (id: string): string => `${id}-result`;

/** How a command's result is drawn: a view type whose data holds the call's `args` and `result`. */
export type ResultViewDeclaration<K extends AnyCommandToken> = Omit<
  ViewDeclaration,
  "type" | "load"
> & {
  /** Adds what the drawing needs beside them (its texts, say). */
  load?: (
    object: ViewObject,
    ctx: Ctx,
    call: { args: ArgsOf<K>; result: ResultOf<K> },
  ) => void | Promise<void>;
};

/** The view of what `token`'s command answers, for a command that opens none itself: shown where a
 * call names a target (`runtime.run(Command, args, { target })`), or for an answer kept from before
 * (`ViewsApi.show`). A command of the fragment's own. Without one, the runtime draws the answer as
 * a plain table. */
export function resultView<K extends AnyCommandToken>(
  token: K,
  { load, data, ...type }: ResultViewDeclaration<K>,
): ViewTypeContribution {
  return viewType({
    title: token.title,
    ...type,
    type: resultType(token.id),
    data: ["args", "result", ...(data ?? [])],
    async load(object, ctx) {
      const { args, result } = object.params as { args: ArgsOf<K>; result: ResultOf<K> };
      object.data.args = args;
      object.data.result = result;
      await load?.(object, ctx, { args, result });
    },
  });
}

export interface ProvideOptions<T, L extends Level> {
  level: L;
  /** The resources it takes: by MIME type ("image/*"), or by name (".md"); either matches. */
  mime?: readonly string[];
  extensions?: readonly string[];
  /** What people call it: an editor's name ("PDF Viewer"), translated by its fragment's
   * messages under `providers.<id>`. */
  title?: string;
  priority?: number;
  /** Only for adapters that are views: the view's result type must match the adapter's. */
  view?: T extends View<infer R> ? ViewToken<R> : never;
  /** The views a handle must offer for this provider to take it: an editor that reads the "text"
   * view is offered for every resource some fragment gives a text view, whatever its MIME type. */
  needs?: readonly (ViewToken<unknown> | string)[];
  /** Only for views whose result depends on the resource alone (not on settings, the time, the
   * caller): core.sdk keeps one result per (params, resource version, registry revision). */
  cache?: boolean;
  /** What the provider is, as plain JSON data (a nature's or a builder's id, title, the fragments
   * it proposes): kept on the contribution, so a catalog reads it with no import side effect and
   * no `create` run (`declaredContributions`). `create` still answers the whole adapter. */
  facts?: Readonly<Record<string, unknown>>;
  /** The adapter for this handle, or `undefined` to decline. */
  create: (handle: HandleOf<L>) => T | undefined;
}

/** An adapter provider: `create` must return what the token says. */
export function provide<T, L extends Level>(
  token: AdapterToken<T>,
  o: ProvideOptions<T, L>,
): AdapterContribution {
  return {
    kind: "adapter",
    id: token.id,
    level: o.level,
    mime: o.mime,
    ...(o.extensions ? { extensions: o.extensions } : {}),
    ...(o.title ? { title: o.title } : {}),
    priority: o.priority,
    view: o.view?.id,
    ...(o.needs ? { needs: o.needs.map((n) => (typeof n === "string" ? n : n.id)) } : {}),
    ...(o.cache ? { cache: true } : {}),
    ...(o.facts ? { facts: o.facts } : {}),
    create: o.create as (handle: Adaptable) => unknown,
  };
}

// biome-ignore lint/suspicious/noExplicitAny: a token of any contract
type AnyCommandToken = CommandToken<any, any, any>;

/** A menu item of a command (`command(Token, run, { menu })`): its title is the command's unless
 * given. */
export type MenuOptions<A = unknown> = Omit<MenuItem, "command" | "title" | "args"> & {
  title?: string;
  args?: Partial<A>;
};

/** The page's side of a command's declaration. */
export interface CommandOptions<A = unknown> {
  /** The page's wording, when it differs from the token's title. */
  title?: string;
  /** Its menu items: one, or several (the menu bar, the status bar, the activity bar). */
  menu?: MenuOptions<A> | readonly MenuOptions<A>[];
}

/**
 * A command, its title and its menu items in one declaration (ADR fragment-declaration-api, point
 * 1). `run` gets a `Ctx` (adapters as the caller, `ctx.get(Token)`) and the token's arguments,
 * and must reply with its result. The app runtime checks its input before it runs, its result
 * and its failures (core.host's command-checks.ts, statewalker/statewalker-root#1005): the
 * validator runs there, never in a server part.
 */
export function command<K extends AnyCommandToken>(
  token: K,
  run: (ctx: Ctx, args: ArgsOf<K>) => Promise<ResultOf<K>>,
  o?: CommandOptions<ArgsOf<K>>,
): CommandContribution;
/** A command that only forwards to an adapter method (`via(Adapter, method, args?)`, prototype
 * P5): no handler written. It still runs in the runtime half: its input checked, the adapter
 * reached as the caller (`ctx.get`), a `failed(code, data)` answer failing it with that declared
 * error, its result checked. The method's result must fit the token's output, its `Failed`
 * answers the token's declared errors. */
export function command<
  K extends AnyCommandToken,
  T,
  M extends MethodOf<T>,
  P extends readonly unknown[] | [],
>(token: K, forwarding: Via<T, M>, o: ViaOptions<ArgsOf<K>, P>): ViaContribution<K, T, M, P>;
/** The same, the command's input as the method's one argument (none, when its input declares no
 * property). */
export function command<K extends AnyCommandToken, T, M extends MethodOf<T>>(
  token: K,
  forwarding: Via<T, M>,
  o?: CommandOptions<ArgsOf<K>>,
): ViaContribution<K, T, M, NoDeclaredInput<ArgsOf<K>> extends true ? [] : [ArgsOf<K>]>;
export function command<A, R, E extends object>(
  token: CommandToken<A, R, E>,
  handler: ((ctx: Ctx, args: A) => Promise<R>) | Via,
  o?: CommandOptions<A> | ViaOptions<A, readonly unknown[]>,
): CommandContribution {
  const forwarding = typeof handler === "function" ? undefined : handler;
  const { args: mapArgs, ...options }: Partial<ViaOptions<A, readonly unknown[]>> = o ?? {};
  const run = forwarding
    ? viaRun(token, forwarding, mapArgs)
    : (handler as (ctx: Ctx, args: A) => Promise<R>);
  const title = options.title ?? token.title;
  const items = options.menu ? ([] as MenuOptions<A>[]).concat(options.menu) : [];
  return {
    kind: "command",
    id: token.id,
    title,
    ...labelsOf(token),
    access: token.access,
    expose: token.expose,
    ...(token.embed ? { embed: token.embed } : {}),
    ...(token.embedIn ? { embedIn: token.embedIn } : {}),
    input: token.input,
    ...(token.output ? { output: token.output } : {}),
    ...(token.errors ? { errors: token.errors as Record<string, JsonSchema> } : {}),
    ...(token.http ? { http: token.http } : {}),
    ...(forwarding ? { via: { adapter: forwarding.adapter.id, method: forwarding.method } } : {}),
    ...(items.length
      ? {
          menus: items.map(
            (m): MenuContribution => ({
              kind: "menu",
              command: token.id,
              ...m,
              title: m.title ?? title ?? token.id,
            }),
          ),
        }
      : {}),
    run: run as (scope: CommandScope, args: unknown) => Promise<unknown>,
  };
}

/** An adapter's methods that answer a promise: what `via` may forward to. */
export type MethodOf<T> = {
  // biome-ignore lint/suspicious/noExplicitAny: any parameters
  [K in keyof T]: T[K] extends (...args: any[]) => Promise<unknown> ? K : never;
}[keyof T] &
  string;

/** What `via` makes: the adapter and its method. Plain data (the catalog and the docs read it). */
export interface Via<T = unknown, M extends string = string> {
  readonly kind: "via";
  readonly adapter: AdapterToken<T>;
  readonly method: M;
}

/** The page's side of a command declared with `via`, and how its input becomes the method's
 * arguments: by default the input is the one argument. */
export interface ViaOptions<A, P extends readonly unknown[]> extends CommandOptions<A> {
  /** The method's arguments from the command's input and context (`({ job }) => [job]`). */
  args: (input: A, ctx: Ctx) => P;
}

type ParamsOf<T, M extends keyof T> = T[M] extends (...args: infer P) => Promise<unknown>
  ? P
  : never;
type ResultOfMethod<T, M extends keyof T> = T[M] extends (...args: never[]) => Promise<infer R>
  ? R
  : never;
type FailedOfErrors<E> = {
  [C in keyof E & string]: Failed<C, E[C]>;
}[keyof E & string];

/** Whether an input type declares no property (`{}`, `Record<string, never>`). */
type NoDeclaredInput<A> = [keyof A] extends [never] ? true : string extends keyof A ? true : false;

/** What `command(Token, via(…), o)` declares: the contribution when forwarding `K` to `T[M]`
 * fits (the arguments `P`, the result in the token's output, each `Failed` answer one of its
 * declared errors); otherwise an object naming what does not fit, which is no contribution, so
 * `contributes: [...]` refuses it. */
export type ViaContribution<K, T, M extends keyof T, P> = [
  P extends readonly never[] ? [] : P,
] extends [ParamsOf<T, M>]
  ? [Exclude<ResultOfMethod<T, M>, Failed>] extends [ResultOf<K>]
    ? [Extract<ResultOfMethod<T, M>, Failed>] extends [never]
      ? CommandContribution
      : [Extract<ResultOfMethod<T, M>, Failed>] extends [FailedOfErrors<ErrorsOf<K>>]
        ? CommandContribution
        : {
            "via: a Failed answer is not one of the command's declared errors": Extract<
              ResultOfMethod<T, M>,
              Failed
            >;
          }
    : {
        "via: the method's result does not fit the command's output": Exclude<
          ResultOfMethod<T, M>,
          Failed
        >;
      }
  : { "via: the arguments do not fit the method's parameters": ParamsOf<T, M> };

/**
 * A command's handler that only forwards to `adapter`'s `method` (prototype P5): `command(Count,
 * via(Greeter, "greetings"))`. The method gets the command's input as its one argument (none when
 * the input declares no property), or what
 * the options' `args(input, ctx)` give (`command(Job, via(Greeter, "greetingJob"), { args: ({ job
 * }) => [job] })`). It runs in the runtime half, through the adapter as the caller: commands still
 * reach the server part only through adapters (ADR fragment-declaration-api, point 2).
 */
export function via<T, M extends MethodOf<T>>(adapter: AdapterToken<T>, method: M): Via<T, M> {
  if (isNoMethod(method)) throw new Error(`via: "${method}" cannot be forwarded`);
  return Object.freeze({ kind: "via" as const, adapter, method });
}

/** The handler `via` stands for, failing with `token`'s declared error on a `failed` answer. */
function viaRun<A, R, E extends object>(
  token: CommandToken<A, R, E>,
  { adapter, method }: Via,
  args: ((input: A, ctx: Ctx) => readonly unknown[]) | undefined,
): (ctx: Ctx, input: A) => Promise<R> {
  return async (ctx, input) => {
    const gateway = ctx.get(adapter) as Record<string, (...a: unknown[]) => Promise<unknown>>;
    const fn = gateway[method];
    if (typeof fn !== "function")
      throw new Error(`No method "${method}" on adapter "${adapter.id}"`);
    const declared = Object.keys(token.input?.properties ?? {}).length > 0;
    const answer = await fn.apply(gateway, [
      ...(args ? args(input, ctx) : declared ? [input] : []),
    ]);
    if (isFailed(answer)) {
      const { code, data } = answer["~failed"];
      return fail(token as CommandToken<A, R, Record<string, unknown>>, code, data);
    }
    return answer as R;
  };
}

/**
 * The fragment's own adapter, declared once (ADR fragment-declaration-api, point 2): the only
 * gateway of its commands and views to its server part, and what other fragments reach through
 * `requires`. core.sdk creates it for each caller (`ctx.get(Token)` in a command or a view's
 * action, the fragment's own or another's); `f.server` acts as that caller, and acting as the
 * runtime is explicit (`f.asRuntime().server`). It is reached only through a `Ctx` (or
 * `handle.getFor(Token, caller)`): `workspace.get(Token)` and `workspace.require(Token)` refuse it.
 */
export function adapter<T, S = ServerMethods, St extends SettingValues = SettingValues>(
  token: AdapterToken<T>,
  factory: (f: AdapterLink<S, St>) => NoInfer<T>,
): AdapterContribution;
/** The fragment's own adapter as a plain forward to its server part (`forward("greet", …)`): the
 * names must be exactly the interface's methods. */
export function adapter<T, N extends keyof T & string>(
  token: AdapterToken<T>,
  forwarding: Forwarding<N>,
  ...exhaustive: [Exclude<keyof T, N>] extends [never]
    ? []
    : [missing: { methods: Exclude<keyof T, N> }]
): AdapterContribution;
export function adapter(
  token: AdapterToken<unknown>,
  factory: ((f: AdapterLink) => unknown) | Forwarding<string>,
): AdapterContribution {
  return {
    kind: "adapter",
    id: token.id,
    level: "workspace",
    create: () => undefined,
    factory: factory as unknown as (f: AdapterLink) => unknown,
  };
}

/** What `forward` makes: an adapter's factory and the names it forwards. */
export type Forwarding<N extends string> = ((f: AdapterLink) => unknown) & {
  readonly forwards: readonly N[];
};

/**
 * A gateway that forwards each of `names` to the server part's method of that name, as the
 * caller the adapter was created for (prototype P1, H3): `adapter(Greeter, forward("greet", …))`.
 * The adapter is a frozen object with those methods only: no `then` (awaiting it calls nothing),
 * no other name (a name outside the interface is no method, refused before any call). Acting as
 * the runtime stays an adapter written by hand (`f.asRuntime()`).
 */
export function forward<const N extends string>(...names: N[]): Forwarding<N> {
  for (const name of names)
    if (isNoMethod(name)) throw new Error(`forward: "${name}" cannot be forwarded`);
  const factory = (f: AdapterLink) => {
    const server = f.server as unknown as Record<string, (...args: unknown[]) => unknown>;
    const gateway: Record<string, unknown> = {};
    for (const name of names)
      gateway[name] = (...args: unknown[]) =>
        (server[name] as (...a: unknown[]) => unknown)(...args);
    return Object.freeze(gateway);
  };
  return Object.assign(factory, { forwards: Object.freeze([...names]) });
}

// ---- the fragment ---------------------------------------------------------------------------------

export interface Fragment<
  S extends ServerMethods = ServerMethods,
  St extends SettingValues = SettingValues,
> {
  id: string;
  /** Its package's version (ADR point 11: `package.json` alone): set where its halves are paired
   * (`withServer`, the host's loader), never in its source. */
  version?: string;
  title?: string;
  /** A sidecar's main fragment: its texts count as that fragment's own, and a runtime with the
   * main fragment loads it too (unless excluded). See `defineSidecar`. */
  sidecarOf?: string;
  /** A sidecar's locale. */
  locale?: string;
  /**
   * Files of its `assets/` folder (icons, images), by name: the build serves them beside the page
   * (`fragments/<id>/assets/<file>`). A sidecar's file of the same name replaces the main
   * fragment's in its locale (`L10n.asset`).
   */
  assets?: readonly string[];
  settings?: St;
  /** Default path rules while it is installed: they only narrow (`DefaultPathRule`). */
  rules?: readonly DefaultPathRule[];
  /** Adapters, commands and views of other fragments (or the runtime) this one needs, by token. */
  requires?: readonly Token[];
  /** The host bindings its server half uses, each reached in its `ServerContext` under the same
   * name (`{ loader: true }`: `ctx.loader`), where the host has it. Its `workflows` are derived
   * from the server part (`defineServer(methods, { workflows })`), never written by hand. */
  bindings?: BindingDeclarations;
  server?: S;
  /** Its adapters, commands, views, menus, settings and texts, as data: read with no link and
   * nothing run (`declaredContributions`). */
  contributes?: readonly Contribution[];
  /** Its answer to the calls back of its Durable Object classes (`bindings.objects`), declared as
   * data: what `f.answer(handler)` sets, handed to the host when its contributions are made (ADR
   * fragment-declaration-api, amendment of 2026-12-21: side effects become declarations). */
  answer?: (op: string, args: unknown[]) => unknown;
  /** Runs when an app runtime has assembled its workspace (each wake, each change of its
   * fragments), as the runtime's own work: what its runtime half hears from then on (the
   * runtime's job changes, statewalker/statewalker-root#880). Returns what stops it, called when
   * that workspace is replaced. Its `scope` is a `Ctx` acting as the runtime (`scope.get(Token)`,
   * `scope.t(key, english)`). */
  start?: (scope: Ctx, f: FragmentLink) => (() => void) | undefined;
  /** What its jobs' steps run in the app runtime, by name (statewalker/statewalker-root#882): a
   * Workflow it started as a job (`ctx.jobs`) calls `this.env.runtime(name, ...args)` from a
   * step, and the runtime runs `steps[name]` on the workspace it has assembled (waking it if it
   * slept), told the job it serves, acting as its starter: `scope.caller` is a handle of theirs
   * for this step alone (their access and their agent's rules, their teams the latest the
   * runtime knows; a starter no longer a member is refused before the step runs), so every
   * caller-scoped API (`Access`, `Projects`, `ctx.get(Token)`) guards it as theirs; a command run
   * for it is refused (it holds no token). A job of the runtime's own: `scope.caller` undefined.
   * For long work that needs the runtime half (projects, mounts, other fragments' adapters):
   * each step one piece of it, so a run that restarts goes on from its last completed step. */
  steps?: StepMethods;
  /** The page side: a module (built from the fragment's folder) and the components it defines.
   * `entries`: other modules of the page side, name -> source (as `source`), built beside it and
   * served at `fragments/<id>/<name>.js`: a page an iframe loads (a sandbox's runtime). */
  client?: { source: string; components: string[]; entries?: Readonly<Record<string, string>> };
  /** What makes it an application that is installed into a workspace: the views it opens there,
   * after those of the workspace's own application, and its defaults for other fragments' settings
   * ("<fragment id>/<key>"), under those of the workspace's own application. Its fragments are what
   * its manifest `requires`. */
  application?: {
    layout?: readonly LayoutView[];
    settings?: Readonly<Record<string, unknown>>;
    /** Its places: with them it is a perspective of the workspace (`Perspective`), which each person
     * may choose, under its `title` (else the fragment's) and `icon`. */
    places?: readonly ApplicationPlace[];
    title?: string | Readonly<Record<string, string>>;
    icon?: string;
  };
}

// biome-ignore lint/suspicious/noExplicitAny: a catalog holds fragments of every server shape
export type AnyFragment = Fragment<any, any>;

/**
 * A sidecar: translations of another fragment (its host), shipped apart from it (a translator's
 * release, a language added later), with no code of its own. Two kinds (ADR
 * fragment-and-key-naming): one locale, `<host>.l10n-<locale>` (`system.explorer.l10n-fr`), or
 * several in one, `<host>.l10n`, its host package's `./l10n` entry (`locales: { fr: {...}, de: {...} }`, and its assets per
 * locale, `assets: { fr: ["icon.svg"] }`, files of `assets/<locale>/`). It declares no
 * keys: its texts are its host's, a single-locale sidecar's winning over a multi-locale one's,
 * and both over the host's own.
 */
export function defineSidecar(o: {
  of: string;
  locale: string;
  version?: string;
  messages: Readonly<Record<string, string>>;
  /** Files of its `assets/` folder: the host's of the same name, for this locale. */
  assets?: readonly string[];
}): Fragment;
export function defineSidecar(o: {
  of: string;
  version?: string;
  locales: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** Files of its `assets/<locale>/` folders, by locale: the host's of the same name. */
  assets?: Readonly<Record<string, readonly string[]>>;
}): Fragment;
export function defineSidecar(o: {
  of: string;
  version?: string;
  locale?: string;
  messages?: Readonly<Record<string, string>>;
  locales?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  assets?: readonly string[] | Readonly<Record<string, readonly string[]>>;
}): Fragment {
  const base = { version: o.version ?? "1.0.0", sidecarOf: o.of };
  if (o.locale)
    return {
      ...base,
      id: `${o.of}.l10n-${o.locale.toLowerCase()}`,
      locale: o.locale,
      assets: o.assets as readonly string[] | undefined,
      contributes: [messages(o.locale as string, o.messages ?? {})],
    };
  const locales = o.locales ?? {};
  const assets = Object.entries((o.assets ?? {}) as Record<string, readonly string[]>).flatMap(
    ([locale, files]) => files.map((file) => `${locale}/${file}`),
  );
  return {
    ...base,
    id: `${o.of}.l10n`,
    ...(assets.length ? { assets } : {}),
    contributes: Object.entries(locales).map(([locale, m]) => messages(locale, m)),
  };
}

/** A fragment as its runtime half declares it: its contributions as data, no `version` (its
 * package's, set where its halves are paired), and no Workflows by hand (its server part's). */
export type FragmentDeclaration<
  S extends ServerMethods = ServerMethods,
  St extends SettingValues = SettingValues,
> = Omit<Fragment<S, St>, "version" | "bindings"> & {
  bindings?: Omit<BindingDeclarations, "workflows">;
};

/** The contributions a fragment declares (`contributes: [...]`), read without running anything. */
export function declaredContributions(fragment: {
  contributes?: unknown;
}): readonly Contribution[] | undefined {
  return Array.isArray(fragment.contributes)
    ? (fragment.contributes as readonly Contribution[])
    : undefined;
}

/** A fragment. Its `bindings.workflows` are derived from its server part's Workflows
 * (`defineServer(methods, { workflows })`). A runtime half built apart from its server part has
 * none: `withServer` pairs them. */
export function defineFragment<
  S extends ServerMethods = ServerMethods,
  St extends SettingValues = SettingValues,
>(declaration: FragmentDeclaration<S, St>): Fragment<S, St> {
  return withWorkflows({
    ...declaration,
    ...(declaration.contributes ? { contributes: [...declaration.contributes] } : {}),
  } as Fragment<S, St>);
}

/**
 * A runtime half paired with its server part, each built and loaded alone (prototype P1, H5;
 * loading ADR point 5): the server module's `server` (`defineServer`) as the fragment's, its
 * Workflows derived; `version` its package's (`package.json`). Returns a new fragment.
 */
export function withServer<S extends ServerMethods, St extends SettingValues>(
  fragment: Fragment<ServerMethods, St> | Fragment<S, St>,
  server: S | undefined,
  o: { version?: string } = {},
): Fragment<S, St> {
  return withWorkflows({
    ...(fragment as Fragment<S, St>),
    ...(server ? { server } : {}),
    ...(o.version !== undefined ? { version: o.version } : {}),
  });
}

/** The Workflows a server part declares (`defineServer(methods, { workflows })`), by name: what a
 * host that loads the server part alone, without its definition, runs. */
export function serverWorkflowsOf(server: unknown): WorkflowDeclaration[] {
  const declared = (
    server as { [WORKFLOWS]?: Readonly<Record<string, WorkflowClass>> } | undefined
  )?.[WORKFLOWS];
  return Object.entries(declared ?? {}).map(([name, c]) => ({ name, class: c }));
}

function withWorkflows<S extends ServerMethods, St extends SettingValues>(
  fragment: Fragment<S, St>,
): Fragment<S, St> {
  if (!(fragment.server as { [WORKFLOWS]?: unknown } | undefined)?.[WORKFLOWS]) return fragment;
  const workflows = serverWorkflowsOf(fragment.server);
  return { ...fragment, bindings: { ...fragment.bindings, workflows } };
}

/**
 * Registers a fragment's contributions (app-runtime side). Checks first, then adds: a taken
 * command id leaves the registry as it was.
 * @param link reaches the fragment's instance: (method, args, caller?) => result; with a caller,
 * the host sets the envelope for the principal it verifies
 * @returns the fragment's `start`, bound to its scope and link: the host calls it once the
 * workspace is assembled
 */
export function contribute(
  registry: Registry,
  fragment: AnyFragment,
  link: (method: string, args: unknown[], caller?: string, key?: string) => Promise<unknown>,
  scope: CommandScope,
  /** Where the instance's events reach the fragment's listeners (`f.on`); none: never. */
  listen: (listener: (event: unknown) => void) => () => void = () => () => {},
  /** Where the fragment's objects' calls back reach its handler (`f.answer`); none: never. */
  answer: (handler: (op: string, args: unknown[]) => unknown) => () => void = () => () => {},
): (() => (() => void) | undefined) | undefined {
  const remote = (caller?: string, key?: string) =>
    new Proxy({} as Remote<ServerMethods>, {
      // no `then`: an adapter that returns this remote as is may be awaited
      get: (_, method) =>
        isNoMethod(method)
          ? undefined
          : (...args: unknown[]) =>
              key === undefined
                ? link(String(method), args, caller)
                : link(String(method), args, caller, key),
    });
  const server = remote();
  const f: FragmentLink = { id: fragment.id, on: listen };
  const contributions = [...(fragment.contributes ?? [])];
  if (fragment.answer) answer(fragment.answer);
  const namespace = fragment.sidecarOf ?? fragment.id;
  /** The context of a call: the scope, adapters as its caller, the fragment's texts. */
  const ctxOf = (s: CommandScope, command?: string): Ctx =>
    contextOf(s, namespace, fragment.id, command);
  /** What an adapter's factory gets, acting as `caller` (none: the runtime). */
  const adapterLink = (workspace: Workspace, caller: string | undefined): AdapterLink => ({
    id: fragment.id,
    workspace,
    ...(caller ? { caller } : {}),
    server: caller ? remote(caller) : server,
    instance: (key) => {
      checkInstanceKey(key);
      return { server: remote(caller, key) };
    },
    asRuntime: () => ({
      server,
      instance: (key) => {
        checkInstanceKey(key);
        return { server: remote(undefined, key) };
      },
    }),
    setting: (key) => workspace.require(Settings).get(`${fragment.id}/${key}`) as never,
    publish: async (change, payload) => workspace.publish(change, payload),
  });
  if (fragment.assets?.length) {
    const namespace = fragment.sidecarOf ?? fragment.id;
    // a multi-locale sidecar's files are `<locale>/<file>`: one entry per locale, in its folder
    const perLocale = new Map<string, string[]>();
    const plain: string[] = [];
    for (const file of fragment.assets) {
      const at = fragment.sidecarOf && !fragment.locale ? file.indexOf("/") : -1;
      if (at < 0) plain.push(file);
      else
        perLocale.set(file.slice(0, at), [
          ...(perLocale.get(file.slice(0, at)) ?? []),
          file.slice(at + 1),
        ]);
    }
    if (plain.length)
      registry.addAssets({ namespace, source: fragment.id, locale: fragment.locale, files: plain });
    for (const [locale, files] of perLocale)
      registry.addAssets({ namespace, source: fragment.id, locale, dir: locale, files });
  }
  checkKeys(fragment, contributions);
  for (const c of contributions) {
    if (c.kind === "command" && registry.command(c.id))
      throw new Error(`Fragment "${fragment.id}": command "${c.id}" is taken`);
    if (c.kind === "viewType" && registry.viewType(c.type))
      throw new Error(`Fragment "${fragment.id}": view type "${c.type}" is taken`);
    if (c.kind === "setting" && !(c.key in (fragment.settings ?? {})))
      throw new Error(`Fragment "${fragment.id}": setting "${c.key}" has no default`);
  }
  registry.addFragment(fragment.id);
  for (const c of contributions) {
    if (c.kind === "adapter") {
      const { factory, ...provider } = c;
      registry.add(
        factory
          ? {
              ...provider,
              source: fragment.id,
              perCaller: true,
              create: (handle, o) =>
                factory(adapterLink(handle as unknown as Workspace, o?.caller)),
            }
          : { ...provider, source: fragment.id },
      );
    } else if (c.kind === "menu") registry.addMenu({ ...c, source: fragment.id });
    else if (c.kind === "menuGroup") registry.addMenuGroup({ ...c, source: fragment.id });
    else if (c.kind === "viewType")
      registry.addViewType({ ...viewOf(c, ctxOf), source: fragment.id });
    else if (c.kind === "filling")
      registry.addFilling({ ...fillingOf(c, ctxOf), source: fragment.id });
    else if (c.kind === "settingsGroup") registry.addSettingsGroup({ ...c, source: fragment.id });
    else if (c.kind === "messages")
      registry.addMessages({
        locale: c.locale,
        namespace: c.namespace ?? fragment.sidecarOf ?? fragment.id,
        messages: c.messages,
        source: fragment.id,
        // the namespace's own texts: its fragment's, or its sidecars'; others' are packs
        owner:
          (c.namespace ?? fragment.sidecarOf ?? fragment.id) ===
          (fragment.sidecarOf ?? fragment.id),
        rank: fragment.sidecarOf ? (fragment.locale ? 2 : 1) : 0,
      });
    else if (c.kind === "setting")
      registry.addSetting({ ...c, key: `${fragment.id}/${c.key}`, source: fragment.id });
    else {
      registry.addCommand({
        id: c.id,
        source: fragment.id,
        title: c.title,
        ...labelsOf(c),
        access: c.access ?? "write",
        // a declared route exposes the command to "http"
        expose:
          c.http && !c.expose?.includes("http") ? [...(c.expose ?? []), "http"] : (c.expose ?? []),
        ...(c.embed ? { embed: c.embed } : {}),
        ...(c.embedIn ? { embedIn: c.embedIn } : {}),
        input: c.input,
        ...(c.output ? { output: c.output } : {}),
        ...(c.errors ? { errors: c.errors } : {}),
        ...(c.http ? { http: c.http } : {}),
        run: async (args, caller, ask, page, at) => {
          const result = await c.run(ctxOf(withCaller(scope, caller, ask, page, at), c.id), args);
          // a view that the command had another part open is its too
          const { surfaceId } = (result ?? {}) as { surfaceId?: unknown };
          if (typeof surfaceId === "string" && registry.has(Views.id))
            scope.workspace.require(Views).shown?.(surfaceId, c.id);
          return result;
        },
      });
      for (const m of c.menus ?? []) registry.addMenu({ ...m, source: fragment.id });
    }
  }
  const start = fragment.start;
  // the typed changes its instance announces (`ctx.emit(changed(Token, payload))`) go out on the
  // workspace, as an adapter's do: the hub reloads the open views that declare them, whichever
  // fragment's they are
  return () => {
    const stop = listen((event) => {
      if (isChangeEvent(event))
        scope.workspace.publish({ kind: "change", id: event.change }, event.payload);
    });
    // the context lives as long as the workspace: its texts are read in the interface language
    // of each call (a language set later counts), not memoised as one call's are
    const ctx = ctxOf(scope);
    const own = start?.(
      { ...ctx, t: (key, english, params) => ctxOf(scope).t(key, english, params) },
      f,
    );
    return () => {
      stop();
      own?.();
    };
  };
}

/** The method by which an adapter tells the pages apart (`OnPage`). A symbol: an adapter that is a
 * proxy to a server part answers to any name. */
export const ON_PAGE: unique symbol = Symbol.for("@statewalker/core.sdk/on-page");

/** An adapter that answers a page: `[ON_PAGE]` gives it for a call that came from `page`, by
 * `user`. */
export interface OnPage<T> {
  [ON_PAGE](call: { page: string; user: string }): T;
}

/** `value` for the page the call of `scope` came from, when it tells the pages apart (`OnPage`). */
function onPage<T>(value: T, { page, caller, runtime }: CommandScope): T {
  if (!page || !caller || typeof value !== "object" || value === null) return value;
  if (!(ON_PAGE in value)) return value;
  const { user } = runtime.principal({ caller });
  return (value as unknown as OnPage<T>)[ON_PAGE]({ page, user });
}

/** `scope` as a call's context (`Ctx`): its adapters as its caller, kept for the call, and the
 * texts of `namespace`. `command`: the one that runs. */
function contextOf(scope: CommandScope, namespace: string, id: string, command?: string): Ctx {
  const bound = new Map<string, unknown>();
  let texts: Promise<(key: string, english: string, params?: object) => string> | undefined;
  return {
    ...scope,
    get<T>(token: AdapterToken<T>): T {
      if (bound.has(token.id)) return bound.get(token.id) as T;
      const found = scope.workspace.getFor(token, scope.caller);
      if (found === undefined)
        throw new Error(`No adapter "${token.id}" on ${scope.workspace.uri}`);
      const value = onPage(found, scope);
      if (token.id === Views.id && (scope.target || scope.within || command)) {
        const at: CallPlace = {
          ...(scope.target ? { target: scope.target } : {}),
          ...(scope.within ? { within: scope.within } : {}),
          ...(command ? { by: command } : {}),
        };
        const views = value as unknown as ViewsApi;
        // a view opened in a slot is a copy: what the call then does by the id it gave is done to it
        const copies = new Map<string, string>();
        const its = (id: string) => copies.get(id) ?? id;
        const placed: ViewsApi = {
          ...views,
          async open(ref) {
            const opened = await views.open(ref, at);
            copies.set(ref.id, opened);
            return opened;
          },
          reload: (id) => views.reload(its(id)),
          close: (id) => views.close(its(id)),
          get: (id) => views.get(its(id)),
          update: (id, fields, options) => views.update(its(id), fields, options),
          ...(views.show ? { show: (call, to) => views.show?.(call, to, at) as never } : {}),
        };
        bound.set(token.id, placed);
        return placed as unknown as T;
      }
      bound.set(token.id, value);
      return value;
    },
    async t(key, english, params) {
      texts ??= translatorOf(scope.workspace, namespace);
      return (await texts)(key, english, params);
    },
    setting: (key) => scope.workspace.require(Settings).get(`${id}/${key}`) as never,
    command: (token) => callOf(scope.runtime, token),
    commands: (api) => commandsOf(scope.runtime, api),
  };
}

/** The texts of `namespace` in the interface language (`Texts`); English, filled, without. */
async function translatorOf(
  workspace: Workspace,
  namespace: string,
): Promise<(key: string, english: string, params?: object) => string> {
  const texts = workspace.get(Texts);
  return texts
    ? ((await texts.translator(namespace)) as (
        key: string,
        english: string,
        params?: object,
      ) => string)
    : (_key, english, params) => fillParams(english, params);
}

/** A view type as the hub runs it: its `load` and actions given a `Ctx` (`load` without a
 * caller), and its translated title in its data. */
function fillingOf(c: FillingContribution, ctxOf: (scope: CommandScope) => Ctx): SlotFilling {
  const { kind: _, args, ...spec } = c;
  return {
    ...spec,
    args: async (view, scope) => args(view, ctxOf(unasked(scope))),
    titled: (scope) => ctxOf(unasked(scope)).t(`fillings.${c.slot}.${c.command}`, c.title),
  };
}

/** `scope` as the runtime's own: one view object serves every connection, so what it loads is
 * nobody's. */
function unasked(scope: CommandScope): CommandScope {
  const { caller: _, ask: __, page: ___, target: _t, within: _w, ...runtime } = scope;
  return runtime;
}

function viewOf(
  c: ViewTypeContribution,
  ctxOf: (scope: CommandScope) => Ctx,
): ViewTypeContribution {
  const { load, actions, title } = c as ViewDeclaration & ViewTypeContribution;
  const local = c.type.slice(c.type.indexOf("/") + 1);
  return {
    ...c,
    ...(title ? { data: [...new Set(["title", ...(c.data ?? [])])] } : {}),
    ...(load || title
      ? {
          async load(object: ViewObject, scope: CommandScope) {
            const ctx = ctxOf(unasked(scope));
            if (title) object.data.title = await ctx.t(`views.${local}`, title);
            await load?.(object, ctx);
          },
        }
      : {}),
    ...(actions
      ? {
          actions: Object.fromEntries(
            Object.entries(actions).map(([name, act]) => [
              name,
              (context: ActionContext) => {
                const ctx = ctxOf(context.scope);
                return act({ ...context, scope: ctx, ctx });
              },
            ]),
          ),
        }
      : {}),
  } as ViewTypeContribution;
}

/** The resource views several fragments may provide by design (ADR resource-views, 2, and
 * `editor` and `inline`, the views every editing fragment gives, core.sdk/a2ui's `Editor` and `Inline`); any other is named
 * `<fragment id>.<name>`. */
export const WELL_KNOWN_VIEWS: readonly string[] = [
  "text",
  "html",
  "thumb",
  "picture",
  "meta",
  "ast",
  "editor",
  "inline",
];

/** Whether `name` is a view `owner` may provide: well-known, or `<owner>.<name>`. */
export const isViewName = (owner: string, name: string): boolean =>
  WELL_KNOWN_VIEWS.includes(name) ||
  (name.startsWith(`${owner}.`) && /^[a-z][a-z0-9-]*$/.test(name.slice(owner.length + 1)));

/**
 * The naming rules (ADR fragment-and-key-naming): a well-formed id; a sidecar contributes only
 * texts; every command and view type a fragment declares is under its own id; its settings' local
 * keys are `[a-z0-9-]` parts (stored as `<id>/<key>`); a resource view it provides has a
 * well-known name or `<id>.<name>` (ADR resource-views, 2); a command exposed as a tool has a tool
 * name every provider takes. Throws on the first broken rule.
 */
export function checkKeys(fragment: AnyFragment, contributions: readonly Contribution[]): void {
  const where = `Fragment "${fragment.id}"`;
  if (!isId(fragment.id)) throw new Error(`${where}: not a well-formed id`);
  if (fragment.sidecarOf) {
    const own = contributions.find((c) => c.kind !== "messages");
    if (own) throw new Error(`${where}: a sidecar declares no ${own.kind}, only texts`);
    const other = contributions.find(
      (c) => c.kind === "messages" && c.namespace && c.namespace !== fragment.sidecarOf,
    );
    if (other?.kind === "messages")
      throw new Error(
        `${where}: a sidecar gives only the texts of "${fragment.sidecarOf}", not of "${other.namespace}"`,
      );
    return;
  }
  const filled = new Set<string>();
  for (const c of contributions) {
    if (c.kind !== "filling") continue;
    const at = `${c.slot} ${c.command}`;
    if (filled.has(at)) throw new Error(`${where}: "${c.command}" fills slot "${c.slot}" twice`);
    filled.add(at);
  }
  for (const key of Object.keys(fragment.settings ?? {}))
    if (!ownsKey(fragment.id, `${fragment.id}/${key}`))
      throw new Error(`${where}: setting "${key}" is not a local key ([a-z0-9-] parts)`);
  for (const c of contributions)
    if (c.kind === "adapter" && c.view !== undefined && !isViewName(fragment.id, c.view))
      throw new Error(
        `${where}: view "${c.view}" is neither well-known (${WELL_KNOWN_VIEWS.join(", ")}) nor "${fragment.id}.<name>"`,
      );
  checkPlaces(fragment.id, fragment.application?.places);
  const routes = new Set<string>();
  for (const c of contributions) {
    if (c.kind !== "command" || !c.http) continue;
    const { method, path } = c.http;
    if (!HTTP_METHODS.includes(method))
      throw new Error(
        `${where}: command "${c.id}": HTTP method "${method}" is not one of ${HTTP_METHODS.join(", ")}`,
      );
    if (!isHttpPath(path))
      throw new Error(
        `${where}: command "${c.id}": HTTP path "${path}" is not [a-z0-9.-] segments or :params`,
      );
    const route = `${method} ${httpShape(path)}`;
    if (routes.has(route)) throw new Error(`${where}: route ${method} ${path} is taken`);
    routes.add(route);
  }
  for (const c of contributions) {
    const key = c.kind === "command" ? c.id : c.kind === "viewType" ? c.type : undefined;
    if (key === undefined) continue;
    if (!ownsKey(fragment.id, key))
      throw new Error(`${where}: ${c.kind} "${key}" is not under "${fragment.id}/"`);
    const odd = c.kind === "command" && c.tags?.find((tag) => !isTag(tag));
    if (odd)
      throw new Error(
        `${where}: command "${key}": "${odd}" is not a tag ("git.write"; fragment.… and level.… are reserved)`,
      );
    if (
      c.kind === "command" &&
      (c.expose ?? []).some((e) => TOOL_EXPOSURES.includes(e)) &&
      toolName(key).length > MAX_TOOL_NAME
    )
      throw new Error(
        `${where}: command "${key}" is too long as a tool name (more than ${MAX_TOOL_NAME})`,
      );
  }
}

/** The ids of the adapters and commands a fragment contributes, read without running it: its
 * contributions are descriptions, and its instance is never called. */
export function providedIds(fragment: AnyFragment): string[] {
  return (fragment.contributes ?? []).flatMap((c) =>
    c.kind === "adapter" || c.kind === "command" ? [c.id] : [],
  );
}

/** Every token a fragment requires is provided (by a fragment or the runtime); throws otherwise. */
export function checkRequires(registry: Registry, fragments: AnyFragment[]): void {
  for (const fragment of fragments)
    for (const token of fragment.requires ?? [])
      if (
        token.kind === "view"
          ? !registry.providers().some((p) => p.view === token.id)
          : !registry.has(token.id)
      )
        throw new Error(
          `Fragment "${fragment.id}" requires ${token.kind} "${token.id}", which nothing in this runtime provides`,
        );
}
