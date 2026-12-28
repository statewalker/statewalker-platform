// A fragment's SERVER HALF loaded at run time (statewalker/statewalker-root#981; ADR
// generic-fragment-do-and-run-time-loaded-code point 2): what runs in the facet of a fragment
// supervisor, beside the fragment's code, and nothing of the platform's own bookkeeping.
//
// The work splits in two. The supervisor's `FragmentCell` keeps what the platform owns: who the
// call is for (the envelope) and the access checks made with it, the instance's alarm, the key
// registry of keyed instances, jobs, and the purge. This cell keeps what the fragment's code
// touches synchronously: its declared state and its own tables, in the facet's SQLite (kept across
// code changes), and the storages it opens. Everything else in the server context is a call back
// to the supervisor through the `FacetHost` given with each call, bound to that call's app runtime,
// instance and envelope: the fragment's code can reach no other runtime or instance than the call's.
//
// Host-free, as FragmentCell: core.host.workerd's facet (its `/facet` entry) runs it in a Durable
// Object facet, and its supervisor wraps the host as an `RpcTarget`.

import {
  ALARM,
  type Envelope,
  type FilesSpec,
  type JobStart,
  type Kv,
  openState,
  type Remote,
  type ResourceAccess,
  type ServerContext,
  type ServerInstances,
  type ServerMethods,
  type State,
  serverWorkflowsOf,
  stateDeclarationOf,
  type WorkerLoader,
  type Workflow,
  type WorkflowClass,
  type WorkflowCreateOptions,
  type WorkflowDeclaration,
  type WorkflowEvent,
  type WorkflowInstance,
  type WorkflowInstanceStatus,
  type WorkflowStep,
  workflowNameIn,
} from "@statewalker/core.sdk";
import { openFiles, watchFiles } from "@statewalker/core.sdk/files";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import type { FilesApi } from "@statewalker/webrun-files";
// registers the `sqlite` backend, which every host has
import { forgetMemory } from "./files-backends.js";
import { sqlKv } from "./kv.js";
import { dropTables } from "./purge.js";
import { runWorkflowClass, type WorkflowHost } from "./workflow-run.js";

export type { WorkflowHost } from "./workflow-run.js";

/** Who a call into a loaded server half is for: set by the supervisor, never by the facet. */
export interface FacetCall {
  appRuntime: string;
  fragmentId: string;
  /** The instance's key: absent in the fragment's main instance. */
  key?: string;
  envelope: Envelope;
  /** Whether the host runs the fragment's Workflows from here: its main instance, on a host with
   * the Workflow of loaded fragments (statewalker/statewalker-root#983). */
  workflows?: boolean;
}

/** One call of a Workflow's API: `create` and `createBatch` answer ids, `get` checks an id. */
export type WorkflowOp =
  | ["create", WorkflowCreateOptions | undefined]
  | ["createBatch", WorkflowCreateOptions[]]
  | ["get" | "status" | "pause" | "resume" | "terminate" | "restart", string]
  | ["sendEvent", string, { type: string; payload?: unknown }];

/** The supervisor's part of a call's server context: what a loaded server half asks its
 * supervisor, bound to the call's app runtime, instance and envelope. Every method may be
 * answered over RPC, so each returns a promise or nothing. */
export interface FacetHost {
  /** The runtime's batched `access/check` for the call's principal (`ctx.access.check`). */
  accessCheck(uris: string[]): Promise<Record<string, ResourceAccess>>;
  /** An event to the call's app runtime (`ctx.emit`). */
  emit(event: unknown): void | Promise<void>;
  /** The runtime half's answer (`ctx.ask`). */
  ask(op: string, args: unknown[]): Promise<unknown>;
  /** The instance's alarm (`ctx.alarm`), kept by the supervisor: a facet cannot set alarms. */
  alarmSet(at: number): void | Promise<void>;
  alarmDelete(): void | Promise<void>;
  /** A server method of the fragment's instance keyed `key` (its main one for `null`). */
  instanceCall(key: string | null, method: string, args: unknown[]): Promise<unknown>;
  /** The keys the fragment's main instance registered. */
  instanceKeys(): Promise<string[]>;
  /** Purges the instance keyed `key` and drops it from the registry. */
  instanceDelete(key: string): Promise<void>;
  /** The fragment's Workflow `name`, for the call's app runtime (`workflowOf(ctx, Flow)`). */
  workflowCall(name: string, op: WorkflowOp): Promise<unknown>;
  /** Starts the fragment's Workflow `name` as a job of the call's caller (`ctx.jobs.start`). */
  jobStart(name: string, options: JobStart): Promise<string>;
}

/** Answers `op` on `workflow`: the supervisor's side of `workflowCall`. */
export async function callWorkflow(workflow: Workflow, op: WorkflowOp): Promise<unknown> {
  switch (op[0]) {
    case "create":
      return (await workflow.create(op[1])).id;
    case "createBatch":
      return (await workflow.createBatch(op[1])).map((i) => i.id);
    case "get":
      return (await workflow.get(op[1])).id;
    case "sendEvent":
      return (await workflow.get(op[1])).sendEvent(op[2]);
    case "status":
    case "pause":
    case "resume":
    case "terminate":
    case "restart":
      return (await workflow.get(op[1]))[op[0]]();
    default:
      throw new Error(`Not a Workflow's method: ${String(op[0])}`);
  }
}

/** A Workflow's API over `call`, as the facet's code uses it. */
function workflowOver(call: (op: WorkflowOp) => Promise<unknown>): Workflow {
  const instance = (id: string): WorkflowInstance => ({
    id,
    status: () => call(["status", id]) as Promise<WorkflowInstanceStatus>,
    pause: () => call(["pause", id]) as Promise<void>,
    resume: () => call(["resume", id]) as Promise<void>,
    terminate: () => call(["terminate", id]) as Promise<void>,
    restart: () => call(["restart", id]) as Promise<void>,
    sendEvent: (event) => call(["sendEvent", id, event]) as Promise<void>,
  });
  return {
    create: async (options) => instance((await call(["create", options])) as string),
    createBatch: async (batch) =>
      ((await call(["createBatch", batch])) as string[]).map((id) => instance(id)),
    get: async (id) => instance((await call(["get", id])) as string),
  };
}

/** A server half as an archive's module gives it: its `server` export (a `./server` entry built
 * alone), or the definition (its default export) that carries it. */
export function serverOfModule(module: {
  server?: unknown;
  default?: { server?: unknown };
}): ServerMethods {
  const server = module.server ?? module.default?.server;
  if (!server || typeof server !== "object") throw new Error("The module holds no server part");
  return server as ServerMethods;
}

/** Runs Workflow `name` of an archive's server module for `run`, an instance of the host's one
 * Workflow of loaded fragments (statewalker/statewalker-root#983): in the dynamic worker of the
 * archive the instance started with, its steps and its host answered over RPC. */
export function runLoadedWorkflow(
  module: Parameters<typeof serverOfModule>[0],
  name: string,
  ctx: unknown,
  run: { appRuntime: string; job?: true; event: WorkflowEvent<unknown> },
  step: WorkflowStep,
  host: WorkflowHost,
): Promise<unknown> {
  const declared = serverWorkflowsOf(serverOfModule(module)).find((w) => w.name === name);
  if (!declared) throw new Error(`The fragment declares no Workflow "${name}"`);
  return runWorkflowClass(declared.class, ctx, run, step, host);
}

/** One loaded server half in its facet: runs its methods over the facet's own storage. */
export class ServerFacetCell {
  #storage: DoSqlStorage;
  #server: ServerMethods;
  #loader: WorkerLoader | undefined;
  #workflows: readonly WorkflowDeclaration[];
  #kv: Kv;
  #state: State | undefined;
  #files = new Map<string, Promise<FilesApi>>();
  /** The latest host of each app runtime: what `ctx.emit` and `ctx.alarm` reach once the call
   * that gave the context has returned (a watcher's events). */
  #hosts = new Map<string, FacetHost>();

  /** `loader`: the Worker Loader the fragment declared (`bindings.loader`), as `ctx.loader`. */
  constructor(storage: DoSqlStorage, server: ServerMethods, loader?: WorkerLoader) {
    this.#storage = storage;
    this.#server = server;
    this.#loader = loader;
    this.#workflows = serverWorkflowsOf(server);
    this.#kv = sqlKv(storage.sql);
  }

  /** Whether the server half has method `method`. */
  has(method: string): boolean {
    return typeof this.#server[method] === "function";
  }

  /** Runs server method `method` for `call`; `host` answers the supervisor's part of the context.
   * `keep`: the host outlives the call (an RPC stub the facet duplicated), so events and alarms
   * set after the call returns still reach the supervisor. */
  async run(
    method: string,
    args: unknown[],
    call: FacetCall,
    host: FacetHost,
    keep?: FacetHost,
  ): Promise<unknown> {
    const fn = this.#server[method];
    if (typeof fn !== "function")
      throw new Error(`"${call.fragmentId}" has no server method "${method}"`);
    if (keep) this.#hosts.set(call.appRuntime, keep);
    const { appRuntime, key, envelope } = call;
    const later = () => this.#hosts.get(appRuntime) ?? host;
    const ctx: ServerContext = {
      ...(this.#loader ? { loader: this.#loader } : {}),
      ...(call.workflows && this.#workflows.length ? this.#workflowsOf(call, host) : {}),
      state: this.#stateOf(),
      storage: this.#storage,
      appRuntime,
      ...(key !== undefined ? { key } : {}),
      instances: this.#instances(call, host),
      envelope,
      access: { check: (uris) => host.accessCheck([...uris]) },
      files: (spec) => this.#open(spec),
      reopen: (spec) => {
        this.#files.delete(JSON.stringify(spec));
        return this.#open(spec);
      },
      emit: (event) => {
        void Promise.resolve(later().emit(event)).catch((e) =>
          console.error(`${call.fragmentId}: an event to ${appRuntime} failed:`, e),
        );
      },
      ask: (op, a = []) => host.ask(op, a),
      watch: async (spec, onChange) => watchFiles(spec, await this.#open(spec), onChange),
      alarm: {
        set: (at) => void Promise.resolve(later().alarmSet(at)).catch(logAlarm(call)),
        delete: () => void Promise.resolve(later().alarmDelete()).catch(logAlarm(call)),
      },
    };
    return fn(ctx, ...args);
  }

  /** Whether the server half answers the alarm (`ALARM`). */
  hasAlarm(): boolean {
    return this.has(ALARM);
  }

  /** Deletes everything the server half stored here: its state, its tables, its storages. */
  purge(): void {
    this.#files.clear();
    forgetMemory(this.#storage);
    dropTables(this.#storage);
    this.#kv = sqlKv(this.#storage.sql);
    this.#state = undefined;
  }

  #stateOf(): State {
    this.#state ??= openState(this.#kv, stateDeclarationOf(this.#server));
    return this.#state;
  }

  /** `ctx.workflows` and `ctx.jobs`: the Workflows found here by value, run by the supervisor. */
  #workflowsOf(
    call: FacetCall,
    host: FacetHost,
  ): Required<Pick<ServerContext, "workflows" | "jobs">> {
    const bindings = { workflows: this.#workflows };
    const nameOf = (workflow: WorkflowClass) =>
      workflowNameIn({ id: call.fragmentId, bindings }, workflow);
    return {
      workflows: {
        of(workflow) {
          const name = nameOf(workflow);
          return workflowOver((op) => host.workflowCall(name, op)) as never;
        },
      },
      jobs: {
        start: async (workflow, { title, params, resources }) =>
          host.jobStart(nameOf(workflow), {
            title,
            params,
            ...(resources ? { resources: [...resources] } : {}),
          }),
      },
    };
  }

  /** `ctx.instances`: this instance directly, the others through the supervisor. */
  #instances(call: FacetCall, host: FacetHost): ServerInstances {
    const self = call.key;
    const remote = (key?: string) =>
      new Proxy({} as Remote<ServerMethods>, {
        get:
          (_, method) =>
          (...args: unknown[]) =>
            key === self
              ? this.run(String(method), args, call, host)
              : host.instanceCall(key ?? null, String(method), args),
      });
    return {
      main: remote(),
      get: (key) => remote(key),
      keys: () => host.instanceKeys(),
      delete: (key) => host.instanceDelete(key),
    };
  }

  #open(spec: FilesSpec): Promise<FilesApi> {
    const k = JSON.stringify(spec);
    let opened = this.#files.get(k);
    if (!opened) {
      opened = openFiles(spec, { storage: this.#storage });
      const mine = opened;
      opened.catch(() => this.#files.get(k) === mine && this.#files.delete(k));
      this.#files.set(k, opened);
    }
    return opened;
  }
}

const logAlarm = (call: FacetCall) => (e: unknown) =>
  console.error(`${call.fragmentId}: its alarm was not kept:`, e);
