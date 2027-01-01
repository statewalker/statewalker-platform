// Jobs: the platform's layer over a fragment's Workflows (statewalker/statewalker-root#880; ADR
// jobs-as-workflows, decision 5), beside the compatible `workflowOf(ctx, Flow)`, which stays
// Cloudflare's API. A Workflow is named by its value (the class or `workflow(fn)` its server part
// declares), its params typed by it:
//
//   ctx.jobs.start(ExportFlow, { title: "Export notes", params })   -> the job's id, at once
//
// A job is a Workflow instance its fragment started through `ctx.jobs`: the app runtime records it
// in its job index (id, fragment, starter, agent mark, title, status), for listing and for routing
// a cancel. Inside its run, `this.env.job` reports progress and log lines (stored in the
// fragment's instance, keyed by the instance's id) and holds the abort signal of a cancel:
//
//   await step.do("rows", async () => {
//     for (let i = 0; i < rows.length; i++) {
//       if (this.env.job?.signal.aborted) break;
//       await this.env.job?.progress({ done: i, total: rows.length });
//     }
//   });
//
// Who: the starter sees and cancels their jobs; admins (the owner) see and cancel all. An agent's
// job runs as its user and is marked with the agent; an agent sees its user's jobs and cancels
// only its own. The runtime provides the `Jobs` adapter; the system.jobs fragment gives people,
// agents and views its commands.
//
// Waiting on a person (ADR agent-and-ui-protocols, decision 4): a job whose run waits for a
// person's answer says so (`JobInfo.waitsOn`): an engine request, an `ask-user`, an approval. A
// Workflow's run marks the wait with `this.env.job.waitOn`; a `JobSource` sets it on its jobs (an
// FSM run with an open request). The Jobs views show it; A2A's INPUT_REQUIRED and AUTH_REQUIRED
// read it.
//
//   await job.waitOn("approval", () => step.waitForEvent("approved", { type: "approve" }));
//
// Cancel is cooperative: it is recorded at once; a job that waits (a sleep, an event, its queue)
// ends cancelled at once; a running step gets its abort signal, no new step starts, and the job
// ends cancelled when that step returns.

import type { CallerOptions } from "./runtime-api.js";
import { adapterToken } from "./tokens.js";
import type { WorkflowClass, WorkflowParams } from "./workflows.js";

/** Where a job stands. `complete`, `errored` and `cancelled` are its end. */
export type JobStatus = "queued" | "running" | "waiting" | "complete" | "errored" | "cancelled";

/** The statuses a job ends in. */
export const JOB_ENDS: readonly JobStatus[] = ["complete", "errored", "cancelled"];

/** Whether `status` is a job's end. */
export const jobEnded = (status: string): boolean =>
  (JOB_ENDS as readonly string[]).includes(status);

/** Whose answer a job waits on: a person's, for an engine request (an FSM run's open request), an
 * `ask-user` (an agent's question) or an approval (a write the Ask policy holds). */
export type JobWaitsOn = "request" | "ask-user" | "approval";

/** The kinds of a person's wait. */
export const JOB_WAITS: readonly JobWaitsOn[] = ["request", "ask-user", "approval"];

/** `value` as a person's wait, or undefined for anything else. */
export const jobWaitsOn = (value: unknown): JobWaitsOn | undefined =>
  (JOB_WAITS as readonly unknown[]).includes(value) ? (value as JobWaitsOn) : undefined;

/** How far a job is: `done` of `total` (units the job chooses; no total: unknown). */
export interface JobProgress {
  done: number;
  total?: number;
}

/** A job as the app runtime's index has it. */
export interface JobInfo {
  id: string;
  /** The fragment whose Workflow runs it, and the Workflow's name there. */
  fragment: string;
  workflow: string;
  /** What it does, for people (in the starter's words or the fragment's). */
  title: string;
  /** The user who started it ("" for the runtime's own work: admins only see it). */
  starter: string;
  /** The agent that started it for the starter, when an agent did. */
  agent?: string;
  status: JobStatus;
  /** A cancel is recorded, and the job has not ended yet. */
  cancelling?: boolean;
  progress?: JobProgress;
  /** The files and folders it works on, by URI: what shows files shows its progress there. */
  resources?: string[];
  /** It waits on a person's answer, and on which kind (none once it ended). */
  waitsOn?: JobWaitsOn;
  /** Its error, once errored. */
  error?: string;
  /** What came of it, in its own words, once complete (an approval: what was asked, and the answer).
   * Its starter is told it. */
  outcome?: string;
  /** When it was started, last changed and ended (ms). */
  created: number;
  updated: number;
  ended?: number;
}

/** One line of a job's log: its stamp (1, 2, …: a reader catches up from the last it has). */
export interface JobLogLine {
  stamp: number;
  at: number;
  text: string;
}

/** A job with its log after a stamp and, once complete, its result. */
export interface JobDetail extends JobInfo {
  log: JobLogLine[];
  /** The stamp of its last log line (0: none): the `since` that reads only what comes next. */
  stamp: number;
  output?: unknown;
}

/** A job changed: started, moved on (status, progress, a log line), cancelled or ended. */
export interface JobEvent {
  job: JobInfo;
  /** It has just ended (once per job). */
  ended?: boolean;
}

/** The app runtime's job index, for the commands and views of jobs (system.jobs). Every method
 * acts for `caller` (a command's `scope.caller`): what they see and may cancel; without one, the
 * runtime's own work, which sees everything. */
export interface JobsApi {
  /** The jobs the caller sees, newest first. */
  list(options?: CallerOptions): Promise<JobInfo[]>;
  /** A job the caller sees, with its log after stamp `since` (0: all of it) and its result.
   * A 404 for one they do not see, as for a missing one. */
  get(id: string, options?: CallerOptions & { since?: number }): Promise<JobDetail>;
  /** Cancels a job (a 403 for one the caller may not cancel, a 404 for one they do not see):
   * the job as it stands after (`cancelled`, or `cancelling` while a step finishes). A job that
   * has ended stays as it ended. */
  cancel(id: string, options?: CallerOptions): Promise<JobInfo>;
  /** Hears every job's changes while the runtime is awake (its sources' too); returns what stops
   * it. */
  onChange(listener: (event: JobEvent) => void): () => void;
  /** Lists a fragment's own jobs beside the index's (`JobSource`): from its runtime half's
   * `start`, which returns what this returns, so a replaced workspace drops it. The runtime
   * refuses a source of another fragment's id, and a call from anywhere but a fragment's start. */
  provide(source: JobSource): () => void;
}

export const Jobs = adapterToken<JobsApi>("runtime/jobs");

/**
 * A fragment's own jobs, kept by the fragment rather than run as its Workflows: an FSM process
 * run, for one (statewalker/statewalker-root#885; ADR jobs-as-workflows, decision 6). Its runtime
 * half provides it to the index (`Jobs.provide`), which lists, reads and cancels its jobs beside
 * the Workflows' under the same rules (`seesJob`, `cancelsJob` on the `starter` and `agent` it
 * answers). Its ids are its own: the index names each `<fragment>:<id>` (`sourceJobId`) and gives
 * the source its own id back. Every method acts for `caller`, as the index's do (without one, the
 * runtime's own work): a source may narrow further by its own rules (a job it hides from the
 * caller: undefined, or left out of the list), never widen them.
 */
export interface JobSource {
  /** The fragment whose jobs these are: their `fragment`. */
  fragment: string;
  /** Its jobs the caller may see (the index then keeps those its rules let them see). */
  list(options?: CallerOptions): Promise<Omit<JobInfo, "fragment">[]>;
  /** A job, its log after stamp `since` (0: all of it): undefined for one it does not hold. */
  get(
    id: string,
    options?: CallerOptions & { since?: number },
  ): Promise<Omit<JobDetail, "fragment"> | undefined>;
  /** Cancels a job the index let the caller cancel; the job as it stands after. */
  cancel(id: string, options?: CallerOptions): Promise<Omit<JobInfo, "fragment">>;
  /** Hears its jobs' changes (an `ended` once per job), for the index's listeners. */
  onChange?(
    listener: (event: { job: Omit<JobInfo, "fragment">; ended?: boolean }) => void,
  ): () => void;
}

/** A source's job as the index names it: `<fragment>:<id>` (a Workflow job's id is a UUID). */
export const sourceJobId = (fragment: string, id: string) => `${fragment}:${id}`;

/** The most files and folders a job names: one working on more names their folder. */
export const MAX_JOB_RESOURCES = 100;

/** What a fragment's server half starts a job with: its title, its Workflow's params and the
 * files and folders it works on, by URI (the first MAX_JOB_RESOURCES are kept). Whoever may read
 * one of them sees that something works on it, never the job's title. */
export interface JobStart<P = unknown> {
  title: string;
  params?: P;
  resources?: readonly string[];
}

/** A fragment's jobs, as its server methods reach them (`ServerContext.jobs`): its Workflows,
 * started as jobs of the caller (the call's envelope: its principal and agent). */
export interface ServerJobs {
  /** Starts Workflow `workflow` (a class or `workflow(fn)` its server part declares, found by
   * identity; one it does not declare throws) as a job; its id, at once. */
  start<H extends WorkflowClass>(
    workflow: H,
    options: JobStart<WorkflowParams<H>>,
  ): Promise<string>;
}

/** A job inside its own run (`this.env.job` of a Workflow started as a job). */
export interface JobHandle {
  /** The job's id (the instance's, as the fragment knows it). */
  id: string;
  /** Reports how far it is: the Jobs views show it at once. */
  progress(progress: JobProgress): Promise<void>;
  /** Adds a line to its log. */
  log(text: string): Promise<void>;
  /** Aborted once the job is cancelled: a running step stops early, and no new step starts. */
  signal: AbortSignal;
  /** Runs `wait` (a step that waits for a person's answer: their event, an `ask-user`, an
   * approval) with the job marked as waiting on them (`JobInfo.waitsOn`) until it returns or
   * throws. */
  waitOn<T>(kind: JobWaitsOn, wait: () => Promise<T>): Promise<T>;
}

/** What a cancelled job's run throws where its next step would start. */
export class JobCancelled extends Error {
  constructor(id = "") {
    super(id ? `Job ${id} was cancelled` : "The job was cancelled");
    this.name = "JobCancelled";
  }
}
