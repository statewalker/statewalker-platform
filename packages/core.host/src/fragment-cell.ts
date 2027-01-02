// PROTOTYPE: the fragment instance: one per (app runtime, fragment), hosting the fragment's
// `server` methods. Their context: `state` (its declared stored state, core.sdk state.ts, over
// the instance's kv), `storage` (the SQLite it lives in, for
// tables of the fragment's own), `appRuntime` (who called), `files(spec)`
// (a FilesApi from the host's backends, files-backends.ts; opened once per spec while the
// instance is awake; a failed open is retried on the next call, a refused grant may come later).
// `alarm` (the instance's one alarm, `ctx.alarm`) is the host's timer: when it comes, the host calls
// the cell's `alarm()`, which runs the fragment's server method `alarm` for the app runtime that
// last called it (statewalker-root#785). Keyed instances (core.sdk instances.ts,
// statewalker-root#954): the same cell serves the fragment's main instance, `<app runtime>/<fragment
// id>`, and each keyed one, `<…>:<key>`, the key the last argument of `invoke`. A keyed instance
// registers in the main one on its first call; the main one's purge purges every registered key. The host's bindings (`bindings`: a Worker Loader) reach
// the server methods of the fragments that declare them (core.sdk `bindingsOf`,
// statewalker-platform#413). `purge` deletes everything it stores: its app runtime's removal
// window has closed.

import {
  ALARM,
  bindingsOf,
  type Catalog,
  checkInstanceKey,
  type Envelope,
  type FilesSpec,
  fragmentBigFiles,
  type HostBindings,
  type InstanceFacets,
  instanceName,
  type JobStart,
  type Kv,
  openState,
  type Remote,
  type ResourceAccess,
  type ServerContext,
  type ServerInstances,
  type ServerJobs,
  type ServerMethods,
  type Standing,
  type State,
  scopedWorkflow,
  stateDeclarationOf,
  type Workflow,
  type WorkflowCaller,
  type WorkflowCode,
  type WorkflowInstanceStatus,
  workflowBindingOf,
  workflowNameIn,
} from "@statewalker/core.sdk";
import { openFiles, watchFiles } from "@statewalker/core.sdk/files";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import type { FilesApi } from "@statewalker/webrun-files";
import type { Env } from "./env.js";
// registers the `sqlite` backend, which every host has
import { forgetMemory } from "./files-backends.js";
import type { JobReport, JobReportAnswer } from "./job-run.js";
import { type JobRecord, JobStore } from "./jobs.js";
import { sqlKv } from "./kv.js";
import { databaseSize, type InstanceParts } from "./parts.js";
import { dropTables } from "./purge.js";
import type { AlarmPort } from "./runtime-cell.js";
import { callWorkflow, type FacetCall, type FacetHost } from "./server-facet.js";
import { CODE_OFF, codeIsOff, folderRefused, isOfHost, noLoader, UNTRUSTED } from "./trust.js";
import { type Counts, isFull, Meter, metered, type Room } from "./use.js";

/** A fragment's server half loaded at run time, in a facet of the instance's supervisor
 * (server-facet.ts; statewalker/statewalker-root#981). */
export interface LoadedServer {
  /** The archive it comes from: the code the Workflow instances it creates keep. */
  code: WorkflowCode;
  /** Whether the server half has method `method`. */
  has(method: string): Promise<boolean>;
  /** Runs its method `method` for `call`; `host` answers what the supervisor keeps. */
  run(method: string, args: unknown[], call: FacetCall, host: FacetHost): Promise<unknown>;
}

/** The server halves a host loads at run time for this instance: the one app runtime
 * `appRuntime` installed from the archive store for `fragmentId`, or undefined when the host runs
 * the fragment's compiled-in server part (its catalog's). */
export interface LoadedServers {
  of(appRuntime: string, fragmentId: string): Promise<LoadedServer | undefined>;
  /** The host's one Workflow of the fragments it loads at run time
   * (statewalker/statewalker-root#983); undefined on a host that binds none: a loaded server half
   * then has no `ctx.workflows`. */
  workflows?: Workflow;
  /** Deletes everything the loaded server halves stored (the instance's purge). */
  purge(): void | Promise<void>;
  /** What the instance loaded, for the debug `stats`. */
  stats?(): unknown;
}

/** Who the instance serves, kept for its alarm and its purge: the app runtime, fragment and key of
 * its last call. */
const SELF = "_self";
/** A keyed instance: set once it registered in its main instance. */
const REGISTERED = "_registered";
/** The main instance's registry of keyed instances: one entry per key. */
const KEYS = "_instances/";
/** Each facet the fragment started here (`ctx.facets`): the purge erases it. */
const FACETS = "_facets/";
/** The application's owner has no room left. */
const IS_FULL = "_full";

/** What an instance answers about its use (`instanceUse`). */
export interface InstanceUse {
  keys: string[];
  /** Those of them it called since it was last asked. */
  called: string[];
  bytes: number;
  counts: Counts;
}

type Self = { appRuntime: string; fragmentId: string; key?: string };

export class FragmentCell {
  kv: Kv;
  readonly wakes: number;
  #storage: DoSqlStorage;
  #meter = new Meter();
  /** What its application's owner has left, as the last call said. */
  #room: Room | undefined;
  /** The keyed instances it called since it was last asked what it used. */
  #called = new Set<string>();
  #catalog: Catalog;
  #files = new Map<string, Promise<FilesApi>>();
  #runtimes: Env["RUNTIME"] | undefined;
  #alarms: AlarmPort | undefined;
  #bindings: HostBindings;
  #jobs: JobStore;
  #fragments: Env["FRAGMENT"] | undefined;
  #loaded: LoadedServers | undefined;
  /** Its fragment's declared state over its kv (`ctx.state`): one object while the instance is
   * awake, a new one once a purge replaced the kv, so a cache keyed by it lives as long. */
  #state: { kv: Kv; fragmentId: string; state: State } | undefined;

  /** `runtimes`: the app runtimes' namespace, for the batched `access/check` (none: a check for
   * the runtime's own work allows everything, and one for a caller answers no access, #428). `alarms`: the host's timer for this instance (none:
   * `ctx.alarm` does nothing). `bindings`: the host's bindings, given to the fragments that
   * declare them (none: every declared binding is undefined). `fragments`: the host's namespace of
   * fragment instances, for keyed instances (none: a fragment reaches no other instance).
   * `loaded`: the server halves the host loads at run time (none: the catalog's only). */
  constructor(
    storage: DoSqlStorage,
    catalog: Catalog,
    runtimes?: Env["RUNTIME"],
    alarms?: AlarmPort,
    bindings: HostBindings = {},
    fragments?: Env["FRAGMENT"],
    loaded?: LoadedServers,
  ) {
    this.#fragments = fragments;
    this.#loaded = loaded;
    this.#storage = metered(storage, this.#meter);
    this.#catalog = catalog;
    this.#runtimes = runtimes;
    this.#alarms = alarms;
    this.#bindings = bindings;
    this.kv = sqlKv(this.#storage.sql);
    this.#jobs = new JobStore(this.#storage.sql);
    // what works by itself before the runtime calls with the room there is now
    if (this.kv.get(IS_FULL)) this.#meter.ceiling = 0;
    this.wakes = (this.kv.get<number>("_wakes") ?? 0) + 1;
    this.kv.put("_wakes", this.wakes);
  }

  /** Runs a server method. `envelope`: who the call is for, set by the app runtime on a link only
   * the host routes (statewalker-root#722), trusted as given. */
  async invoke(
    appRuntime: string,
    fragmentId: string,
    method: string,
    args: unknown[],
    envelope: Envelope = { appRuntime },
    key?: string,
    room?: Room,
  ) {
    this.#hold(room);
    // the server half the runtime installed from the archive store, if any; the catalog's otherwise
    const loaded = await this.#loaded?.of(appRuntime, fragmentId);
    const fragment = this.#catalog.fragments.get(fragmentId);
    const fn = fragment?.server?.[method];
    if (!loaded && typeof fn !== "function")
      throw new Error(`"${fragmentId}" has no server method "${method}"`);
    if (key !== undefined) {
      checkInstanceKey(key);
      // registered before anything is stored here, so the main instance's purge reaches it
      if (!this.kv.get(REGISTERED)) {
        await this.#instance(appRuntime, fragmentId).call("instanceAdd", [
          appRuntime,
          fragmentId,
          key,
        ]);
        this.kv.put(REGISTERED, true);
      }
    }
    const self = this.kv.get<Self>(SELF);
    if (self?.appRuntime !== appRuntime || self.fragmentId !== fragmentId || self.key !== key)
      this.kv.put(SELF, { appRuntime, fragmentId, ...(key !== undefined ? { key } : {}) });
    const runtimes = this.#runtimes;
    const alarms = this.#alarms;
    const callEnvelope = { ...envelope, appRuntime };
    // what the platform keeps, whichever code runs the method: the envelope and the access checks
    // made with it, the instance's other instances, its events, its alarm
    const instances = this.#instances(appRuntime, fragmentId, key, callEnvelope);
    const platform = {
      appRuntime,
      ...(key !== undefined ? { key } : {}),
      instances,
      envelope: callEnvelope,
      access: {
        // for a caller, the runtime decides; with no runtime to ask, nothing is readable: never
        // every URI granted (#428). The runtime's own work (no principal) may read everything.
        check: async (uris: readonly string[]) =>
          !envelope.principal
            ? Object.fromEntries(uris.map((u) => [u, "admin" as const]))
            : runtimes
              ? ((await runtimes
                  .getByName(appRuntime)
                  .call("accessCheck", [envelope, [...uris]])) as Record<string, ResourceAccess>)
              : Object.fromEntries(uris.map((u) => [u, "hidden" as const])),
      },
      // to the app runtime that called, as its internal `instanceEvent`; lost when it is gone
      emit: (event: unknown) => {
        void runtimes
          ?.getByName(appRuntime)
          .call("instanceEvent", [fragmentId, event])
          .catch((e) => console.error(`${fragmentId}: an event to ${appRuntime} failed:`, e));
      },
      // the runtime half's answer (`f.answer`), as the app runtime's internal `objectCall`
      // (statewalker/statewalker-root#942): for what the instance's Durable Object classes ask
      ask: async (op: string, args: unknown[] = []) => {
        if (!runtimes) throw new Error(`${fragmentId}: no app runtime to ask`);
        return runtimes.getByName(appRuntime).call("objectCall", [fragmentId, op, args]);
      },
      alarm: {
        set: (at: number) => alarms?.set(at),
        delete: () => alarms?.delete(),
      },
    } satisfies Partial<ServerContext>;
    if (loaded) {
      // the server half runs in its facet; it asks the platform's part through this host, bound
      // to this call (statewalker/statewalker-root#981). Its Workflows and jobs (#983) run on the
      // host's one Workflow, on the archive installed now; from the main instance only, as below
      const { code } = loaded;
      const runs = key === undefined && this.#loaded?.workflows !== undefined;
      const main = () => {
        if (!runs) throw new Error(`"${fragmentId}" runs no Workflows here`);
      };
      const host: FacetHost = {
        accessCheck: (uris) => platform.access.check(uris),
        emit: (event) => platform.emit(event),
        ask: (op, a) => platform.ask(op, a),
        alarmSet: (at) => platform.alarm.set(at),
        alarmDelete: () => platform.alarm.delete(),
        instanceCall: (k, m, a) =>
          (k === null ? instances.main : instances.get(k))[m]?.(...a) as Promise<unknown>,
        instanceKeys: () => instances.keys(),
        instanceDelete: (k) => instances.delete(k),
        workflowCall: async (name, op) => {
          main();
          const creating = (ids: string[]) => this.#jobs.created(name, ids, true);
          return callWorkflow(this.#workflow(appRuntime, fragmentId, name, { code, creating }), op);
        },
        jobStart: async (name, options) => {
          main();
          return this.#startJob(appRuntime, fragmentId, callEnvelope, String(name), options, code);
        },
      };
      return loaded.run(
        method,
        args,
        {
          appRuntime,
          fragmentId,
          ...(key !== undefined ? { key } : {}),
          envelope: callEnvelope,
          ...(runs ? { workflows: true } : {}),
        },
        host,
      );
    }
    // Workflows and jobs start from the main instance only (their runs call it back)
    /** Whether code that people chose is theirs to run here; with `folders`, whether the folders
     * of this machine are theirs to open (trust.ts). */
    const trusted = async (folders = false) =>
      !runtimes ||
      ((await runtimes
        .getByName(appRuntime)
        .call("trusts", [envelope.principal, folders])) as boolean);
    const loads = fragment?.bindings?.loader === true && this.#bindings.loader;
    const withheld = loads && (codeIsOff() ? CODE_OFF : (await trusted()) ? undefined : UNTRUSTED);
    const host = withheld
      ? { ...this.#bindings, loader: noLoader(withheld), facets: undefined }
      : this.#bindings;
    const open = async (spec: FilesSpec) => {
      if (isOfHost(spec.backend) && !(await trusted(true))) throw folderRefused();
      return this.#open(spec);
    };
    const { workflows, facets, ...others } = bindingsOf(
      fragment,
      host,
      appRuntime,
      (workflow, ids) => this.#jobs.created(workflow, ids),
    );
    const ctx: ServerContext = {
      ...others,
      ...(facets && { facets: this.#facetsOf(facets) }),
      ...(workflows && key === undefined
        ? { workflows, jobs: this.#serverJobs(appRuntime, fragmentId, callEnvelope) }
        : {}),
      ...platform,
      // its declared state, over the same kv; checked by core.sdk's validator here, in the host
      state: this.#stateOf(fragmentId, fragment?.server),
      used: (counts) => this.#meter.add({ modelTokens: Number(counts.modelTokens) || 0 }),
      storage: this.#storage,
      files: open,
      reopen: (spec) => {
        this.#files.delete(JSON.stringify(spec));
        return open(spec);
      },
      watch: async (spec, onChange) => watchFiles(spec, await open(spec), onChange),
      standing: async () =>
        runtimes
          ? ((await runtimes
              .getByName(appRuntime)
              .call("standing", envelope.principal ? [envelope.principal] : [])) as Standing)
          : "person",
    };
    return (fn as (...a: unknown[]) => unknown)(ctx, ...args);
  }

  /** The object's facets, each noted when it first starts, so that the purge finds it. */
  #facetsOf(facets: InstanceFacets): InstanceFacets {
    return {
      get: (name, start) => {
        if (!this.kv.get(FACETS + name)) this.kv.put(FACETS + name, true);
        return facets.get(name, start);
      },
      abort: (name, reason) => facets.abort(name, reason),
      ...(facets.delete && {
        delete: async (name) => {
          await facets.delete?.(name);
          this.kv.delete(FACETS + name);
        },
      }),
    };
  }

  #stateOf(fragmentId: string, server: unknown): State {
    const kept = this.#state;
    if (kept?.kv === this.kv && kept.fragmentId === fragmentId) return kept.state;
    const state = openState(this.kv, stateDeclarationOf(server));
    this.#state = { kv: this.kv, fragmentId, state };
    return state;
  }

  // ---- keyed instances (statewalker/statewalker-root#954; core.sdk instances.ts) -------------

  /** The host's stub of the fragment's instance keyed `key` (its main one without). */
  #instance(appRuntime: string, fragmentId: string, key?: string) {
    if (!this.#fragments) throw new Error(`"${fragmentId}" reaches no other instance on this host`);
    return this.#fragments.getByName(instanceName(appRuntime, fragmentId, key));
  }

  /** `ctx.instances`: the fragment's own instances, called with `envelope`; this one directly. */
  #instances(
    appRuntime: string,
    fragmentId: string,
    self: string | undefined,
    envelope: Envelope,
  ): ServerInstances {
    const remote = (key?: string) =>
      new Proxy({} as Remote<ServerMethods>, {
        get:
          (_, method) =>
          (...args: unknown[]) => {
            if (key === self)
              return this.invoke(appRuntime, fragmentId, String(method), args, envelope, key);
            const called = () => void (key !== undefined && this.#called.add(key));
            called();
            const answer = this.#instance(appRuntime, fragmentId, key).call("invoke", [
              ...[appRuntime, fragmentId, String(method), args, envelope],
              ...(key !== undefined || this.#room ? [key] : []),
              ...(this.#room ? [this.#room] : []),
            ] as never);
            // once more at its end: a report made meanwhile saw it before what the call wrote
            void Promise.resolve(answer).then(called, called);
            return answer;
          },
      });
    const main = remote();
    return {
      main,
      get: (key) => {
        checkInstanceKey(key);
        return remote(key);
      },
      keys: async () =>
        self === undefined
          ? this.instanceKeys()
          : ((await this.#instance(appRuntime, fragmentId).call("instanceKeys", [])) as string[]),
      delete: async (key) => {
        checkInstanceKey(key);
        if (self === undefined) await this.instanceDelete(appRuntime, fragmentId, key);
        else
          await this.#instance(appRuntime, fragmentId).call("instanceDelete", [
            appRuntime,
            fragmentId,
            key,
          ]);
      },
    };
  }

  /** A keyed instance of this main one called for the first time: it joins the registry. */
  instanceAdd(appRuntime: string, fragmentId: string, key: string) {
    checkInstanceKey(key);
    if (!this.kv.get(SELF)) this.kv.put(SELF, { appRuntime, fragmentId });
    this.kv.put(`${KEYS}${key}`, true);
  }

  /** The keys this main instance registered, sorted. */
  instanceKeys(): string[] {
    return this.kv
      .list(KEYS)
      .map(([k]) => k.slice(KEYS.length))
      .sort();
  }

  /** What of its app runtime this instance stands for: its keyed instances, the Workflow instances
   * it started, and the size of its database (that of a loaded server half is not counted). */
  instanceParts(): InstanceParts {
    return {
      keys: this.instanceKeys(),
      workflows: this.#jobs.instances(),
      bytes: databaseSize(this.#storage),
    };
  }

  /** What this instance used since it was last asked, the size of its database, and the instances
   * it registered. */
  instanceUse(): InstanceUse {
    const called = [...this.#called];
    this.#called.clear();
    return {
      called,
      keys: this.instanceKeys(),
      bytes: databaseSize(this.#storage),
      counts: this.#meter.take(),
    };
  }

  /** Holds the instance to the room that is left, which a call of the runtime says. */
  #hold(room: Room | undefined) {
    if (!room || room.at === this.#room?.at) return;
    this.#room = room;
    this.#meter.hold(room, () => databaseSize(this.#storage));
    const full = isFull(room);
    if (full !== !!this.kv.get(IS_FULL))
      if (full) this.kv.put(IS_FULL, true);
      else this.kv.delete(IS_FULL);
  }

  /** Purges the instance keyed `key` and drops it from the registry. */
  async instanceDelete(appRuntime: string, fragmentId: string, key: string) {
    checkInstanceKey(key);
    await this.#instance(appRuntime, fragmentId, key).call("purge", []);
    this.kv.delete(`${KEYS}${key}`);
  }

  // ---- jobs (statewalker/statewalker-root#880; jobs.ts) ------------------------------------------

  /** The fragment's Workflow `name` of app runtime `appRuntime`, its instances jobs or not. With
   * `code`, the host's one Workflow of loaded fragments: the instances it creates run that code. */
  #workflow(
    appRuntime: string,
    fragmentId: string,
    name: string,
    o: {
      job?: boolean;
      caller?: WorkflowCaller;
      code?: WorkflowCode;
      creating?: (ids: string[]) => void;
    } = {},
  ) {
    let binding: Workflow | undefined;
    if (o.code) binding = this.#loaded?.workflows;
    else if (
      this.#catalog.fragments.get(fragmentId)?.bindings?.workflows?.some((w) => w.name === name)
    )
      binding = this.#bindings.workflows?.[workflowBindingOf(fragmentId, name)];
    if (!binding) throw new Error(`"${fragmentId}" has no Workflow "${name}" here`);
    return scopedWorkflow(binding, appRuntime, fragmentId, name, o);
  }

  /** The Workflow of job `id`, as its record says it was started: to read or end its instance,
   * whose code its own envelope names (none is given here). */
  #workflowOfJob(appRuntime: string, fragmentId: string, workflow: string, id: string) {
    const { loaded } = this.#jobs.read(id, Number.MAX_SAFE_INTEGER);
    return this.#workflow(
      appRuntime,
      fragmentId,
      workflow,
      loaded ? { code: { owner: "", archive: "" } } : {},
    );
  }

  /** `ctx.jobs`: a Workflow started as a job of the envelope's principal (and agent), recorded in
   * the app runtime's index before it starts. */
  #serverJobs(appRuntime: string, fragmentId: string, envelope: Envelope): ServerJobs {
    return {
      start: async (handle, options) => {
        // by value: the Workflow its server part declares, found by identity (throws otherwise)
        const name = workflowNameIn(this.#catalog.fragments.get(fragmentId) ?? {}, handle);
        return this.#startJob(appRuntime, fragmentId, envelope, name, options);
      },
    };
  }

  async #startJob(
    appRuntime: string,
    fragmentId: string,
    envelope: Envelope,
    name: string,
    { title, params, resources }: JobStart,
    code?: WorkflowCode,
  ): Promise<string> {
    // the run acts as its starter: their principal and agent, never their teams or role as
    // they stood now (the runtime resolves those when the run calls: a starter out of a team
    // since leaves the run nothing of it)
    const caller: WorkflowCaller | undefined = envelope.principal
      ? {
          principal: envelope.principal,
          ...(envelope.agent !== undefined ? { agent: envelope.agent } : {}),
        }
      : undefined;
    const workflow = this.#workflow(appRuntime, fragmentId, name, {
      job: true,
      ...(caller ? { caller } : {}),
      ...(code ? { code } : {}),
    });
    const id = crypto.randomUUID();
    // the job's own record: what the index reads, never what a caller of the index says
    this.#jobs.open(
      id,
      {
        workflow: name,
        title: String(title ?? ""),
        starter: envelope.principal ?? "",
        ...(envelope.agent !== undefined ? { agent: envelope.agent } : {}),
        ...(resources ? { resources } : {}),
      },
      code !== undefined,
    );
    const index = this.#runtimes?.getByName(appRuntime);
    await index?.call("jobStarted", [fragmentId, id]);
    try {
      await workflow.create({ id, params });
    } catch (e) {
      this.#jobs.report(id, { status: "errored", error: String((e as Error)?.message ?? e) });
      await index?.call("jobUpdate", [id]).catch(() => {});
      throw e;
    }
    return id;
  }

  /** A job's run reports (jobs.ts `jobRun`): kept here, its status line told to the app
   * runtime's index. Whether a cancel was recorded, and whether a run that says it runs did before. */
  async jobReport(
    appRuntime: string,
    _fragmentId: string,
    id: string,
    report: JobReport,
  ): Promise<JobReportAnswer> {
    const before = report.status === "running" ? this.#jobs.read(id).status : undefined;
    const began = before === "running" || before === "waiting";
    const cancelled = this.#jobs.report(id, report);
    // the index reads the job back from this instance (jobRead): the report names it only
    if (
      report.status ||
      report.progress ||
      report.log !== undefined ||
      report.waitsOn !== undefined
    )
      await this.#runtimes
        ?.getByName(appRuntime)
        .call("jobUpdate", [id])
        .catch((e) => console.error(`Job ${id}: its index was not told:`, e));
    return { cancelled, ...(began ? { began } : {}) };
  }

  /** A job's run calls its fragment's runtime step `method` (`Fragment.steps`,
   * statewalker/statewalker-root#882): passed to the app runtime, which runs it as its own work.
   * Refused for a job this instance never started. */
  async jobStep(
    appRuntime: string,
    fragmentId: string,
    id: string,
    method: string,
    args: unknown[] = [],
  ): Promise<unknown> {
    if (!this.#jobs.read(id).job) throw new Error(`"${fragmentId}" started no job ${String(id)}`);
    const runtimes = this.#runtimes;
    if (!runtimes) throw new Error(`No app runtime runs the steps of job ${id}`);
    return runtimes
      .getByName(appRuntime)
      .call("jobStep", [fragmentId, id, method, Array.isArray(args) ? args : []]);
  }

  /** A job as kept here (its log after stamp `since`), with its instance's status from the engine
   * when `engine` (none where the host runs no Workflows, or it has gone). The engine is asked
   * first and the record read after: a run reports its end before it returns, so an engine that
   * says it ended means the record holds every report of its run (statewalker-platform#450). */
  async jobRead(
    appRuntime: string,
    fragmentId: string,
    workflow: string,
    id: string,
    since = 0,
    engine = false,
  ): Promise<JobRecord & { engine?: WorkflowInstanceStatus }> {
    if (!engine) return this.#jobs.read(id, since);
    let status: WorkflowInstanceStatus | undefined;
    try {
      const instance = await this.#workflowOfJob(appRuntime, fragmentId, workflow, id).get(id);
      status = await instance.status();
    } catch {
      // no engine here, or the instance has gone: the record alone
    }
    const record = this.#jobs.read(id, since);
    return status ? { ...record, engine: status } : record;
  }

  /** Records a cancel of job `id`; a job that waits (queued, sleeping, for an event, paused) is
   * terminated at once: "cancelled". A running one learns it at its next report: "cancelling".
   * `waiting`: its run reported it waits (the index's status), for an engine that reports a
   * sleeping instance as running (Miniflare's, under `wrangler dev`). */
  async jobCancel(
    appRuntime: string,
    fragmentId: string,
    workflow: string,
    id: string,
    waiting = false,
  ): Promise<"cancelled" | "cancelling" | "ended"> {
    this.#jobs.cancel(id);
    const instance = await this.#workflowOfJob(appRuntime, fragmentId, workflow, id).get(id);
    const { status } = await instance.status();
    if (["complete", "errored", "terminated"].includes(status)) return "ended";
    if (status === "running" && !waiting) return "cancelling";
    await instance.terminate();
    const fragment = this.#catalog.fragments.get(fragmentId);
    const bigFiles = fragmentBigFiles(fragment, this.#bindings.bigFiles);
    await fragment?.bindings?.workflows
      ?.find((w) => w.name === workflow)
      ?.class.cancelled?.(bigFiles ? { bigFiles } : {}, id);
    this.#jobs.report(id, { status: "cancelled" });
    return "cancelled";
  }

  /** The host's alarm came: runs the fragment's server method `alarm` for the app runtime of the
   * instance's last call, as the runtime's own work. Nothing when it was never called or the
   * fragment has no such method. */
  async alarm() {
    const self = this.kv.get<Self>(SELF);
    if (!self) return;
    const loaded = await this.#loaded?.of(self.appRuntime, self.fragmentId);
    const server = this.#catalog.fragments.get(self.fragmentId)?.server;
    if (loaded ? !(await loaded.has(ALARM)) : typeof server?.[ALARM] !== "function") return;
    await this.invoke(self.appRuntime, self.fragmentId, ALARM, [], undefined, self.key);
  }

  #open(spec: FilesSpec): Promise<FilesApi> {
    const key = JSON.stringify(spec);
    let opened = this.#files.get(key);
    if (!opened) {
      opened = openFiles(spec, { storage: this.#storage });
      const mine = opened;
      opened.catch(() => this.#files.get(key) === mine && this.#files.delete(key));
      this.#files.set(key, opened);
    }
    return opened;
  }

  /** Deletes everything this instance stores: its kv and every storage it holds (its app
   * runtime's removal window closed, statewalker-root#741), and first every keyed instance it
   * registered, each dropped from the registry once purged, so a failure leaves the rest listed
   * for a retry. It reads as never used after. */
  async purge() {
    const self = this.kv.get<Self>(SELF);
    for (const key of this.instanceKeys()) {
      if (self) await this.#instance(self.appRuntime, self.fragmentId, key).call("purge", []);
      this.kv.delete(`${KEYS}${key}`);
    }
    // what a loaded server half stored, in its facet
    await this.#loaded?.purge();
    for (const [name] of this.kv.list(FACETS))
      await this.#bindings.facets?.delete?.(name.slice(FACETS.length));
    this.#files.clear();
    forgetMemory(this.#storage);
    dropTables(this.#storage);
    this.kv = sqlKv(this.#storage.sql);
    this.#jobs = new JobStore(this.#storage.sql);
  }

  stats() {
    return {
      wakes: this.wakes,
      keys: this.kv.list().map(([k]) => k),
      ...(this.#loaded?.stats ? { loaded: this.#loaded.stats() } : {}),
    };
  }

  /** Everything in its kv and the tables beside it (the `sqlite` storages' files), as the host's
   * disk holds them (debug: the checks that no secret is kept). */
  dump() {
    const { sql } = this.#storage;
    const tables = sql
      .exec("SELECT name FROM sqlite_master WHERE type = 'table'")
      .toArray()
      .map((r) => String(r.name));
    return Object.fromEntries(
      tables.map((t) => [
        t,
        sql
          .exec(`SELECT * FROM "${t}"`)
          .toArray()
          .map((row) =>
            Object.values(row).map((v) => (v instanceof Uint8Array ? `<${v.length} bytes>` : v)),
          ),
      ]),
    );
  }
}
