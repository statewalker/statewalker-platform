// A fragment's Workflows (statewalker/statewalker-root#879; ADR jobs-as-workflows, decision 4):
// declared in its host bindings,
//
//   defineFragment({ …, bindings: { workflows: [{ name: "export", class: ExportFlow }] } })
//
// each class a `WorkflowEntrypoint` (Cloudflare's API: `run(event, step)`, `step.do`, `step.sleep`,
// `step.waitForEvent`) exported from the fragment's server module. Every host runs it on a
// Workflows engine (workerd's own on workerd and CellB, Cloudflare's on Cloudflare) and gives the
// fragment's server methods its Workflow API by value, `workflowOf(ctx, ExportFlow)`: `create`,
// `createBatch`, `get`, and each instance's `status`, `pause`, `resume`, `terminate`, `restart`,
// `sendEvent`.
//
// Handles (ADR fragment-declaration-api, amendment of 2026-12-21: Workflows by value). Code names
// a Workflow by its value, the class or the `workflow(fn)` the server part declares, never by its
// name: `ctx.jobs.start(ExportFlow, …)`, `workflowOf(ctx, ExportFlow)`. The value is found by
// identity among the declared ones, and its params and output type the calls; one not declared
// throws. Its name, the key in `defineServer(methods, { workflows: { export: ExportFlow } })`,
// stays its identity on the host (bindings, classes, the instances and jobs that store it), so
// renaming the key orphans running instances.
//
// Scope. A host has one Workflow per (fragment, name): `workflowNameOf` names it, `workflowBindingOf`
// binds it, so no fragment reaches another fragment's. Its instances are shared by the app runtimes
// of the host, so `workflowOf(ctx, …)` scopes their ids to the app runtime that calls: the host's id is
// `<the runtime's scope><the fragment's id>`, the scope a fixed-length hash of the runtime's name
// (`workflowScopeOf`), and the fragment sees its own id only.
// A fragment whose code is loaded at run time (statewalker/statewalker-root#983) has no Workflow of
// its own on the host: every such fragment's instances are the host's one Workflow's. Their scope
// then hashes the runtime, the fragment and the Workflow's name together, and their envelope also
// names the code they run (`WorkflowCode`), for their whole life.
// The params travel inside an envelope that says whose instance it is (`openWorkflowEvent`), so the
// host's entrypoint class for the Workflow checks it runs its own fragment's instances only.
//
// core.sdk imports no Worker API: `WorkflowEntrypoint` here is the platform's base class, with
// the shape of `cloudflare:workers`' (ctx, env, run), so the same code could extend Cloudflare's.

import type { BigFiles } from "./big-files.js";
import type { Catalog } from "./catalog.js";
import type { JobHandle } from "./jobs.js";

/** A duration as Workflows take it: milliseconds, or "<n> <unit>" ("10 seconds", "1 hour"). */
export type WorkflowDuration = number | `${number} ${string}`;

/** A step's options (Cloudflare's `WorkflowStepConfig`). */
export interface WorkflowStepConfig {
  retries?: {
    limit: number;
    delay: WorkflowDuration;
    backoff?: "constant" | "linear" | "exponential";
  };
  timeout?: WorkflowDuration;
}

/** What a Workflow's `run` gets: its params, when it was created, its instance id. */
export interface WorkflowEvent<P = unknown> {
  payload: Readonly<P>;
  timestamp: Date;
  instanceId: string;
}

/** The steps of a run (Cloudflare's `WorkflowStep`): each completed one's result is kept, and a run
 * that starts again returns it without running the step again. */
export interface WorkflowStep {
  do<T>(name: string, callback: () => Promise<T>): Promise<T>;
  do<T>(name: string, config: WorkflowStepConfig, callback: () => Promise<T>): Promise<T>;
  sleep(name: string, duration: WorkflowDuration): Promise<void>;
  sleepUntil(name: string, timestamp: Date | number): Promise<void>;
  waitForEvent<T = unknown>(
    name: string,
    options: { type: string; timeout?: WorkflowDuration },
  ): Promise<{ payload: T; timestamp: Date; type: string }>;
}

/** An instance's status (Cloudflare's `InstanceStatus`), its `output` the Workflow's result. */
export interface WorkflowInstanceStatus<O = unknown> {
  status:
    | "queued"
    | "running"
    | "paused"
    | "errored"
    | "terminated"
    | "complete"
    | "waiting"
    | "waitingForPause"
    | "unknown";
  error?: { name: string; message: string } | string | null;
  output?: O;
}

/** One instance of a Workflow (Cloudflare's `WorkflowInstance`), `O` its result. */
export interface WorkflowInstance<O = unknown> {
  id: string;
  status(): Promise<WorkflowInstanceStatus<O>>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  terminate(): Promise<void>;
  restart(): Promise<void>;
  sendEvent(event: { type: string; payload?: unknown }): Promise<void>;
}

/** What a new instance gets: its id (a fresh one when absent) and its params. */
export interface WorkflowCreateOptions<P = unknown> {
  id?: string;
  params?: P;
}

/** A Workflow's API (Cloudflare's `Workflow` binding), as `workflowOf(ctx, Flow)`: `P` its
 * params, `O` its result. */
export interface Workflow<P = unknown, O = unknown> {
  create(options?: WorkflowCreateOptions<P>): Promise<WorkflowInstance<O>>;
  createBatch(batch: WorkflowCreateOptions<P>[]): Promise<WorkflowInstance<O>[]>;
  get(id: string): Promise<WorkflowInstance<O>>;
}

/** What a fragment's Workflow reaches as `this.env`: the app runtime its instance belongs to, and
 * the fragment's own server methods on that runtime's instance, called as the runtime's own work. */
export interface WorkflowEnv {
  appRuntime: string;
  server(method: string, ...args: unknown[]): Promise<unknown>;
  /** The platform's job, when the instance was started as one (`ctx.jobs`, jobs.ts): its
   * progress, log and cancel signal. Undefined for an instance `workflowOf(ctx, …)` created. */
  job?: JobHandle;
  /** In a job's run (`ctx.jobs`): runs the fragment's runtime step `method` (`Fragment.steps`)
   * in its app runtime, acting as the job's starter (`Fragment.steps`), and answers its result. Undefined for an
   * instance `workflowOf(ctx, …)` created. Call it from inside a `step.do`, so a run that restarts does
   * not run a completed one again. */
  runtime?: (method: string, ...args: unknown[]) => Promise<unknown>;
  /** The fragment's big files on this host, as its server methods' `ctx.bigFiles` (big-files.ts). */
  bigFiles?: BigFiles;
}

/** A fragment's Workflow: Cloudflare's `WorkflowEntrypoint` shape, its env the platform's. */
export abstract class WorkflowEntrypoint<P = unknown, E = WorkflowEnv> {
  protected ctx: unknown;
  protected env: E;
  constructor(ctx: unknown, env: E) {
    this.ctx = ctx;
    this.env = env;
  }
  abstract run(event: WorkflowEvent<P>, step: WorkflowStep): Promise<unknown>;
}

/** A class a fragment declares as a Workflow. */
export type WorkflowClass = (abstract new (
  ctx: unknown,
  env: WorkflowEnv,
) => { run(event: WorkflowEvent<never>, step: WorkflowStep): Promise<unknown> }) & {
  /** Undoes what a job's run began, when the job is cancelled while the run rests (it sleeps, waits
   * for an event, or to try a step again): the run is then ended and hears nothing of it. A run
   * that works hears it by itself (`JobCancelled`). `id` is the run's `event.instanceId`. */
  cancelled?(env: Pick<WorkflowEnv, "bigFiles">, id: string): Promise<void>;
};

/** A Workflow's params, as its class's `run` takes them (`WorkflowEntrypoint<P>`, `workflow<P>`). */
export type WorkflowParams<H> = H extends abstract new (
  // biome-ignore lint/suspicious/noExplicitAny: any constructor
  ...args: any[]
) => { run(event: WorkflowEvent<infer P>, ...rest: never[]): unknown }
  ? P
  : never;

/** A Workflow's result, as its class's `run` answers it: the `output` of its instances' status. */
export type WorkflowOutput<H> = H extends abstract new (
  // biome-ignore lint/suspicious/noExplicitAny: any constructor
  ...args: any[]
) => { run(...args: never[]): Promise<infer O> }
  ? O
  : unknown;

/** A Workflow's API by its handle (`workflowOf`): typed by its params and its result. */
export type WorkflowOf<H> = Workflow<WorkflowParams<H>, WorkflowOutput<H>>;

/** A fragment's Workflows as its server methods reach them (`ServerContext.workflows`): by value,
 * through `workflowOf(ctx, Flow)`. */
export interface ServerWorkflows {
  /** Workflow `workflow` (a class the server part declares in `workflows`), its instance ids this
   * app runtime's own. Throws for one it does not declare, and for one this host does not run. */
  of<H extends WorkflowClass>(workflow: H): WorkflowOf<H>;
}

/**
 * Workflow `workflow` of the fragment whose server method got `ctx`: a class (or `workflow(fn)`)
 * its server part declares (`defineServer(methods, { workflows })`), found by identity, typed by
 * its params and its result. Throws where the host runs no Workflows, and for a value the server
 * part does not declare.
 *
 * @example
 *   const instance = await workflowOf(ctx, greetLater).get(job);
 *   const { output } = await instance.status(); // typed: greetLater's result
 */
export function workflowOf<H extends WorkflowClass>(
  ctx: { workflows?: ServerWorkflows },
  workflow: H,
): WorkflowOf<H> {
  if (!ctx.workflows) throw new Error("This host runs no Workflows");
  return ctx.workflows.of(workflow);
}

/** One Workflow a fragment declares (`bindings.workflows`). */
export interface WorkflowDeclaration {
  /** Its name, its identity on hosts: letters, digits, "-" and "_". */
  name: string;
  class: WorkflowClass;
}

/** The name `declarations` give Workflow `workflow`, found by identity. Throws for a value they do
 * not hold: a Workflow is reached by the value its server part declares, never by its name. */
export function workflowNameIn(
  fragment: { id?: string; bindings?: { workflows?: readonly WorkflowDeclaration[] } },
  workflow: WorkflowClass,
): string {
  const declared = fragment.bindings?.workflows?.find((w) => w.class === workflow);
  if (!declared)
    throw new Error(
      `"${fragment.id ?? "?"}" has not declared the Workflow ${typeof workflow === "function" && workflow.name ? `${workflow.name} ` : ""}(declare it in defineServer(methods, { workflows }))`,
    );
  return declared.name;
}

/** A Workflow of the catalog, as a host configures it. */
export interface CatalogWorkflow {
  fragment: string;
  name: string;
  /** Its name in the host's configuration (workerd's and wrangler's `workflows`). */
  workflow: string;
  /** Its binding in the host's Worker env. */
  binding: string;
  /** The class the host's Worker exports for it (workerd runs one Workflow per class). */
  className: string;
}

/** A Workflow's id or name: what workerd and Cloudflare take. */
const ID = /^[a-zA-Z0-9_][a-zA-Z0-9-_]*$/;
const NAME = /^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,63}$/;

/** FNV-1a, 32 bits, as 8 hex digits: a short tag that keeps truncated names apart. */
function tag(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** The host's name of fragment `id`'s Workflow `name` (at most 64 characters). */
export function workflowNameOf(id: string, name: string): string {
  const full = `${id.replace(/[^a-zA-Z0-9]/g, "-")}--${name}`;
  return NAME.test(full) ? full : `${full.slice(0, 55)}-${tag(full)}`;
}

/** The binding of fragment `id`'s Workflow `name` in the host's Worker env. */
export const workflowBindingOf = (id: string, name: string) =>
  `WORKFLOW__${id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}__${name
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "_")}`;

/** The class a host's Worker exports for fragment `id`'s Workflow `name`. */
export const workflowClassOf = (id: string, name: string) =>
  `FragmentWorkflow__${id.replace(/[^a-zA-Z0-9]/g, "_")}__${name.replace(/[^a-zA-Z0-9]/g, "_")}`;

/** The Workflows the catalog's fragments declare, as hosts configure them. Throws on a name a
 * host does not take, or on two that would share a host name or binding. */
export function workflowsOf(catalog: Catalog): CatalogWorkflow[] {
  const out: CatalogWorkflow[] = [];
  const taken = new Map<string, string>();
  for (const f of catalog.fragments.values())
    for (const w of f.bindings?.workflows ?? []) {
      if (!ID.test(w.name)) throw new Error(`${f.id}: "${w.name}" is not a Workflow name`);
      const entry = {
        fragment: f.id,
        name: w.name,
        workflow: workflowNameOf(f.id, w.name),
        binding: workflowBindingOf(f.id, w.name),
        className: workflowClassOf(f.id, w.name),
      };
      for (const key of [`w:${entry.workflow}`, `b:${entry.binding}`, `c:${entry.className}`]) {
        const other = taken.get(key);
        if (other)
          throw new Error(`${other} and ${f.id}/${w.name} would share ${key.slice(2)} on a host`);
        taken.set(key, `${f.id}/${w.name}`);
      }
      out.push(entry);
    }
  return out;
}

/** The host's name of its one Workflow of the fragments it loads at run time. */
export const LOADED_WORKFLOW = "fragment-workflow";

/** The longest instance id workerd and Cloudflare take. */
const MAX_ID = 100;

/** The code an instance runs when its fragment is loaded at run time: the archive its app runtime
 * had installed when the instance was created, in the store's scope of `owner`. The instance keeps
 * it to its end, whatever is installed since (statewalker/statewalker-root#983): a run that starts
 * again replays its steps, which only the same code names alike. */
export interface WorkflowCode {
  owner: string;
  archive: string;
}

const scopes = new Map<string, Promise<string>>();

/** The scope of an app runtime's instance ids: "r", the first 128 bits of the SHA-256 of its name
 * in hex, and "-": the same length for every runtime (34 characters), so the ids a fragment gives
 * keep 66 of the host's 100, and two runtimes never share one but by a collision of SHA-256. */
export const workflowScopeOf = (appRuntime: string): Promise<string> => scopeOf(appRuntime);

/** The scope of the ids of fragment `fragment`'s Workflow `workflow` in app runtime `appRuntime`
 * within the host's one Workflow of loaded fragments, whose instances every fragment shares. */
export const loadedWorkflowScopeOf = (
  appRuntime: string,
  fragment: string,
  workflow: string,
): Promise<string> => scopeOf(JSON.stringify([appRuntime, fragment, workflow]));

function scopeOf(name: string): Promise<string> {
  let scope = scopes.get(name);
  if (!scope) {
    scope = crypto.subtle.digest("SHA-256", new TextEncoder().encode(name)).then((hash) => {
      const hex = [...new Uint8Array(hash).slice(0, 16)]
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      return `r${hex}-`;
    });
    scopes.set(name, scope);
  }
  return scope;
}

/** The longest id a fragment may give an instance: what the scope leaves of the host's 100. */
export const MAX_WORKFLOW_ID = MAX_ID - 34;

/** The key of the envelope around an instance's params. */
const ENVELOPE = "statewalker.workflow";

/** Who a job runs for (`ctx.jobs`): its starter's user and agent, so the run's calls to its
 * fragment act as them (statewalker/statewalker-root#880). No teams or role: the runtime resolves
 * them when the run calls, from what it knows of the user then. */
export interface WorkflowCaller {
  principal: string;
  agent?: string;
}

interface Envelope {
  /** `job`: started as a job of the platform's (`ctx.jobs`); `caller`: who it runs for; `code`:
   * the archive it runs, for a fragment loaded at run time. */
  [ENVELOPE]: {
    fragment: string;
    workflow: string;
    appRuntime: string;
    job?: true;
    caller?: WorkflowCaller;
    code?: WorkflowCode;
  };
  payload: unknown;
}

/** A Workflow's event as its fragment's class sees it: the params out of their envelope, the id
 * without its scope; with whose instance it is, the app runtime the envelope names checked against
 * the id's scope. Undefined for an event no `workflowOf(ctx, …)` made. */
export async function openWorkflowEvent<P = unknown>(
  event: WorkflowEvent<unknown>,
): Promise<
  | {
      fragment: string;
      workflow: string;
      appRuntime: string;
      job?: true;
      caller?: WorkflowCaller;
      code?: WorkflowCode;
      event: WorkflowEvent<P>;
    }
  | undefined
> {
  const sealed = event.payload as Partial<Envelope> | undefined;
  const who = sealed?.[ENVELOPE];
  if (!who || typeof who.appRuntime !== "string") return undefined;
  const scope = await (who.code
    ? loadedWorkflowScopeOf(who.appRuntime, who.fragment, who.workflow)
    : workflowScopeOf(who.appRuntime));
  if (!event.instanceId.startsWith(scope)) return undefined;
  return {
    ...who,
    event: {
      ...event,
      payload: sealed.payload as P,
      instanceId: event.instanceId.slice(scope.length),
    },
  };
}

/** Workflow `binding` as fragment `fragment` of app runtime `appRuntime` reaches its Workflow
 * `workflow`: ids scoped to the runtime, params sealed with whose they are; with `job`, the
 * instances it creates are the platform's jobs (`ctx.jobs`: their run gets `env.job`), run for
 * `caller` when given; with `code`, `binding` is the host's one Workflow of loaded fragments: the
 * ids are this fragment's Workflow's own there, and the instances it creates run that code;
 * `creating` hears the ids of the instances about to be created. */
export function scopedWorkflow(
  binding: Workflow,
  appRuntime: string,
  fragment: string,
  workflow: string,
  options: {
    job?: boolean;
    caller?: WorkflowCaller;
    code?: WorkflowCode;
    creating?: (ids: string[]) => void;
  } = {},
): Workflow {
  const scope = options.code
    ? loadedWorkflowScopeOf(appRuntime, fragment, workflow)
    : workflowScopeOf(appRuntime);
  const checked = async (id: string) => {
    if (!ID.test(id) || id.length > MAX_WORKFLOW_ID)
      throw new Error(
        `(instance.invalid_id) Instance ID "${id}" is invalid: letters, digits, "-" and "_", at most ${MAX_WORKFLOW_ID}`,
      );
    return `${await scope}${id}`;
  };
  const seal = async (o: WorkflowCreateOptions = {}): Promise<WorkflowCreateOptions> => ({
    id: await checked(o.id ?? crypto.randomUUID()),
    params: {
      [ENVELOPE]: {
        fragment,
        workflow,
        appRuntime,
        ...(options.job ? { job: true as const } : {}),
        ...(options.caller ? { caller: options.caller } : {}),
        ...(options.code ? { code: options.code } : {}),
      },
      payload: o.params,
    } satisfies Envelope,
  });
  /** The host's instance, its id as the fragment knows it. */
  const own = (instance: WorkflowInstance, id: string): WorkflowInstance => ({
    id,
    status: () => instance.status(),
    pause: () => instance.pause(),
    resume: () => instance.resume(),
    terminate: () => instance.terminate(),
    restart: () => instance.restart(),
    sendEvent: (event) => instance.sendEvent(event),
  });
  const creating = options.creating ?? (() => {});
  const idOf = async (o: WorkflowCreateOptions) => (o.id ?? "").slice((await scope).length);
  return {
    async create(options) {
      const sealed = await seal(options);
      const id = await idOf(sealed);
      creating([id]);
      return own(await binding.create(sealed), id);
    },
    async createBatch(batch) {
      const sealed = await Promise.all(batch.map(seal));
      const ids = await Promise.all(sealed.map(idOf));
      creating(ids);
      const made = await binding.createBatch(sealed);
      return made.map((instance, i) => own(instance, ids[i] ?? ""));
    },
    async get(id) {
      return own(await binding.get(await checked(id)), id);
    },
  };
}
