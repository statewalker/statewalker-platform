// A fragment's Workflows (statewalker/statewalker-root#879; ADR jobs-as-workflows, decision 4):
// declared in its host bindings,
//
//   defineFragment({ …, bindings: { workflows: [{ name: "export", class: ExportFlow }] } })
//
// each class a `WorkflowEntrypoint` (Cloudflare's API: `run(event, step)`, `step.do`, `step.sleep`,
// `step.waitForEvent`) exported from the fragment's server module. Every host runs it on a
// Workflows engine (workerd's own on workerd and CellB, Cloudflare's on Cloudflare) and gives the
// fragment's server methods its Workflow API as `ctx.workflows.<name>`: `create`, `createBatch`,
// `get`, and each instance's `status`, `pause`, `resume`, `terminate`, `restart`, `sendEvent`.
//
// Scope. A host has one Workflow per (fragment, name): `workflowNameOf` names it, `workflowBindingOf`
// binds it, so no fragment reaches another fragment's. Its instances are shared by the app runtimes
// of the host, so `ctx.workflows` scopes their ids to the app runtime that calls: the host's id is
// `<the runtime's scope><the fragment's id>`, the scope a fixed-length hash of the runtime's name
// (`workflowScopeOf`), and the fragment sees its own id only.
// The params travel inside an envelope that says whose instance it is (`openWorkflowEvent`), so the
// host's entrypoint class for the Workflow checks it runs its own fragment's instances only.
//
// The kernel imports no Worker API: `WorkflowEntrypoint` here is the platform's base class, with
// the shape of `cloudflare:workers`' (ctx, env, run), so the same code could extend Cloudflare's.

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

/** An instance's status (Cloudflare's `InstanceStatus`). */
export interface WorkflowInstanceStatus {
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
  output?: unknown;
}

/** One instance of a Workflow (Cloudflare's `WorkflowInstance`). */
export interface WorkflowInstance {
  id: string;
  status(): Promise<WorkflowInstanceStatus>;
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

/** A Workflow's API (Cloudflare's `Workflow` binding), as `ctx.workflows.<name>`. */
export interface Workflow<P = unknown> {
  create(options?: WorkflowCreateOptions<P>): Promise<WorkflowInstance>;
  createBatch(batch: WorkflowCreateOptions<P>[]): Promise<WorkflowInstance[]>;
  get(id: string): Promise<WorkflowInstance>;
}

/** What a fragment's Workflow reaches as `this.env`: the app runtime its instance belongs to, and
 * the fragment's own server methods on that runtime's instance, called as the runtime's own work. */
export interface WorkflowEnv {
  appRuntime: string;
  server(method: string, ...args: unknown[]): Promise<unknown>;
  /** The platform's job, when the instance was started as one (`ctx.jobs`, jobs.ts): its
   * progress, log and cancel signal. Undefined for an instance `ctx.workflows` created. */
  job?: JobHandle;
  /** In a job's run (`ctx.jobs`): runs the fragment's runtime step `method` (`Fragment.steps`)
   * in its app runtime, acting as the job's starter (`Fragment.steps`), and answers its result. Undefined for an
   * instance `ctx.workflows` created. Call it from inside a `step.do`, so a run that restarts does
   * not run a completed one again. */
  runtime?: (method: string, ...args: unknown[]) => Promise<unknown>;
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
export type WorkflowClass = abstract new (
  ctx: unknown,
  env: WorkflowEnv,
) => { run(event: WorkflowEvent<never>, step: WorkflowStep): Promise<unknown> };

/** One Workflow a fragment declares (`bindings.workflows`). */
export interface WorkflowDeclaration {
  /** Its name in `ctx.workflows`: letters, digits, "-" and "_". */
  name: string;
  class: WorkflowClass;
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

/** The longest instance id workerd and Cloudflare take. */
const MAX_ID = 100;

const scopes = new Map<string, Promise<string>>();

/** The scope of an app runtime's instance ids: "r", the first 128 bits of the SHA-256 of its name
 * in hex, and "-": the same length for every runtime (34 characters), so the ids a fragment gives
 * keep 66 of the host's 100, and two runtimes never share one but by a collision of SHA-256. */
export function workflowScopeOf(appRuntime: string): Promise<string> {
  let scope = scopes.get(appRuntime);
  if (!scope) {
    scope = crypto.subtle.digest("SHA-256", new TextEncoder().encode(appRuntime)).then((hash) => {
      const hex = [...new Uint8Array(hash).slice(0, 16)]
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      return `r${hex}-`;
    });
    scopes.set(appRuntime, scope);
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
  /** `job`: started as a job of the platform's (`ctx.jobs`); `caller`: who it runs for. */
  [ENVELOPE]: {
    fragment: string;
    workflow: string;
    appRuntime: string;
    job?: true;
    caller?: WorkflowCaller;
  };
  payload: unknown;
}

/** A Workflow's event as its fragment's class sees it: the params out of their envelope, the id
 * without its scope; with whose instance it is, the app runtime the envelope names checked against
 * the id's scope. Undefined for an event no `ctx.workflows` made. */
export async function openWorkflowEvent<P = unknown>(
  event: WorkflowEvent<unknown>,
): Promise<
  | {
      fragment: string;
      workflow: string;
      appRuntime: string;
      job?: true;
      caller?: WorkflowCaller;
      event: WorkflowEvent<P>;
    }
  | undefined
> {
  const sealed = event.payload as Partial<Envelope> | undefined;
  const who = sealed?.[ENVELOPE];
  if (!who || typeof who.appRuntime !== "string") return undefined;
  const scope = await workflowScopeOf(who.appRuntime);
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
 * `caller` when given. */
export function scopedWorkflow(
  binding: Workflow,
  appRuntime: string,
  fragment: string,
  workflow: string,
  options: { job?: boolean; caller?: WorkflowCaller } = {},
): Workflow {
  const scope = workflowScopeOf(appRuntime);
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
  const idOf = async (o: WorkflowCreateOptions) => (o.id ?? "").slice((await scope).length);
  return {
    async create(options) {
      const sealed = await seal(options);
      return own(await binding.create(sealed), await idOf(sealed));
    },
    async createBatch(batch) {
      const sealed = await Promise.all(batch.map(seal));
      const made = await binding.createBatch(sealed);
      return Promise.all(
        made.map(async (instance, i) => own(instance, await idOf(sealed[i] ?? {}))),
      );
    },
    async get(id) {
      return own(await binding.get(await checked(id)), id);
    },
  };
}
