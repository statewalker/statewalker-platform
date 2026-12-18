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
// `<the runtime's scope><the fragment's id>`, the scope an encoding of the runtime's name that no
// other name has and that never occurs inside another's, and the fragment sees its own id only.
// The params travel inside an envelope that says whose instance it is (`openWorkflowEvent`), so the
// host's entrypoint class for the Workflow checks it runs its own fragment's instances only.
//
// The kernel imports no Worker API: `WorkflowEntrypoint` here is the platform's base class, with
// the shape of `cloudflare:workers`' (ctx, env, run), so the same code could extend Cloudflare's.

import type { Catalog } from "./catalog.js";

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

/** The scope of an app runtime's instance ids: its name, every character outside [A-Za-z0-9-] as
 * "_" and two hex digits per UTF-8 byte, after "r" and before "_-", which no scope holds inside. */
export function workflowScopeOf(appRuntime: string): string {
  let out = "r";
  for (const byte of new TextEncoder().encode(appRuntime)) {
    const c = String.fromCharCode(byte);
    out += /[A-Za-z0-9-]/.test(c) ? c : `_${byte.toString(16).padStart(2, "0")}`;
  }
  return `${out}_-`;
}

/** The app runtime a scoped id belongs to, and the id the fragment sees; undefined if not one. */
function unscope(id: string): { appRuntime: string; id: string } | undefined {
  const at = id.indexOf("_-");
  if (!id.startsWith("r") || at < 0) return undefined;
  const bytes: number[] = [];
  const scope = id.slice(1, at);
  for (let i = 0; i < scope.length; i++) {
    if (scope[i] === "_") {
      bytes.push(Number.parseInt(scope.slice(i + 1, i + 3), 16));
      i += 2;
    } else bytes.push(scope.charCodeAt(i));
  }
  return { appRuntime: new TextDecoder().decode(new Uint8Array(bytes)), id: id.slice(at + 2) };
}

/** The key of the envelope around an instance's params. */
const ENVELOPE = "statewalker.workflow";

interface Envelope {
  [ENVELOPE]: { fragment: string; workflow: string };
  payload: unknown;
}

/** A Workflow's event as its fragment's class sees it: the params out of their envelope, the id
 * without its scope; with whose instance it is. Undefined for an event no `ctx.workflows` made. */
export function openWorkflowEvent<P = unknown>(
  event: WorkflowEvent<unknown>,
): { fragment: string; workflow: string; appRuntime: string; event: WorkflowEvent<P> } | undefined {
  const sealed = event.payload as Partial<Envelope> | undefined;
  const who = sealed?.[ENVELOPE];
  const scoped = unscope(event.instanceId);
  if (!who || !scoped) return undefined;
  return {
    ...who,
    appRuntime: scoped.appRuntime,
    event: { ...event, payload: sealed.payload as P, instanceId: scoped.id },
  };
}

/** Workflow `binding` as fragment `fragment` of app runtime `appRuntime` reaches its Workflow
 * `workflow`: ids scoped to the runtime, params sealed with whose they are. */
export function scopedWorkflow(
  binding: Workflow,
  appRuntime: string,
  fragment: string,
  workflow: string,
): Workflow {
  const scope = workflowScopeOf(appRuntime);
  const checked = (id: string) => {
    if (!ID.test(id)) throw new Error(`(instance.invalid_id) Instance ID "${id}" is invalid`);
    return `${scope}${id}`;
  };
  const seal = (o: WorkflowCreateOptions = {}): WorkflowCreateOptions => ({
    id: checked(o.id ?? crypto.randomUUID()),
    params: { [ENVELOPE]: { fragment, workflow }, payload: o.params } satisfies Envelope,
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
  const idOf = (o: WorkflowCreateOptions) => (o.id ?? "").slice(scope.length);
  return {
    async create(options) {
      const sealed = seal(options);
      return own(await binding.create(sealed), idOf(sealed));
    },
    async createBatch(batch) {
      const sealed = batch.map(seal);
      const made = await binding.createBatch(sealed);
      return made.map((instance, i) => own(instance, idOf(sealed[i] ?? {})));
    },
    async get(id) {
      return own(await binding.get(checked(id)), id);
    },
  };
}
