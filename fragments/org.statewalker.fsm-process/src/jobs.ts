// The fragment's runs in the Jobs views (statewalker/statewalker-root#885; ADR jobs-as-workflows,
// decision 6: "the Jobs views and the access rules treat FSM runs and Workflow instances alike").
// Its runtime half's `start` provides them to the runtime's job index (core.kernel's `JobSource`):
//
//   a run as a job   `<fragment>:<run>`; its starter the run's owner, its agent mark the agent
//                    that started it (kept by the server half's `start`); `workflow` its process;
//                    its status the run's (`running`; `completed` → `complete`, `failed` →
//                    `errored`, `cancelled` and `terminated` → `cancelled`), as the run's view
//                    shows it; its log the run's history, a line per entry as the debugger's
//                    History panel lists it; it waits on a person (`waitsOn: "request"`) while
//                    it has an open request (requests.ts).
//   who              the index's rules (the starter and admins see and cancel; an agent cancels
//                    only its own), after the fragment's: a run a path rule hides from the caller
//                    is not theirs to see (members.ts), and each read is the caller's own.
//   cancel           the fragment's own cancel (the engine's, which offers the run's charts the
//                    cancel), as the caller, then every open view of the fragment reads again.
//   changes          heard where the fragment's own views are refreshed (views.ts `refresh`) and
//                    on every list or read: each run whose status moved since is told to the index
//                    (`ended` once, as it ends). A run that ends with nobody acting on the
//                    runtime (a timer, while no one reads) is told at the next list or read.

import {
  Access,
  type CommandScope,
  type JobInfo,
  type JobSource,
  type JobStatus,
  Jobs,
  jobEnded,
  type Workspace,
} from "@statewalker/core.kernel";
import { ID, runUri } from "./api.js";
import { serverOf } from "./link.js";
import { type Member, onRun } from "./members.js";
import type { Link, RunJob } from "./server.js";
import { refresh } from "./views.js";

type Job = Omit<JobInfo, "fragment">;

/** A run's status as a job's. */
export const jobStatus = (status: RunJob["status"]): JobStatus =>
  status === "completed"
    ? "complete"
    : status === "failed"
      ? "errored"
      : status === "cancelled" || status === "terminated"
        ? "cancelled"
        : "running";

/** A run as a job. */
export function runAsJob(r: RunJob): Job {
  const status = jobStatus(r.status);
  const created = r.startedAt ?? 0;
  return {
    id: r.run,
    workflow: r.process,
    title: `${r.process} ${r.run}`,
    starter: r.owner,
    ...(r.agent ? { agent: r.agent } : {}),
    status,
    ...(r.waitsOn && !jobEnded(status) ? { waitsOn: r.waitsOn } : {}),
    created,
    updated: r.endedAt ?? created,
    ...(jobEnded(status) ? { ended: r.endedAt ?? created } : {}),
  };
}

/** Who calls (a command's caller token), as members.ts knows them; undefined for the runtime's
 * own work. */
function memberFor(scope: CommandScope, caller: string | undefined): Member | undefined {
  if (!caller) return undefined;
  const who = scope.runtime.principal({ caller });
  const access = scope.workspace.registry.has(Access.id)
    ? scope.workspace.require(Access).of({ caller })
    : undefined;
  return { who, at: access ?? (() => who.level) };
}

/** What tells the index of the runs' changes, per workspace (views.ts `refresh` calls it). */
const notifiers = new WeakMap<Workspace, () => Promise<void>>();

/** The runs of `workspace` changed (an act, a view's action): the index hears what moved. */
export function runsChanged(workspace: Workspace): Promise<void> {
  return notifiers.get(workspace)?.() ?? Promise.resolve();
}

/** The fragment's runs as jobs, for the runtime's job index: its runtime half's `start`. */
export function startJobs(scope: CommandScope, f: Link): (() => void) | undefined {
  const { workspace } = scope;
  if (!workspace.registry.has(Jobs.id)) return undefined;
  const server = () => serverOf(f, workspace);
  const listeners = new Set<(event: { job: Job; ended?: boolean }) => void>();
  /** Each run's status and wait as last told; undefined until first read (what was there is not
   * news). */
  let known: Map<string, { status: JobStatus; waitsOn?: string }> | undefined;
  const observe = (runs: RunJob[]) => {
    const first = known === undefined;
    const before = known ?? new Map<string, { status: JobStatus; waitsOn?: string }>();
    const told = (r: RunJob) => ({ status: jobStatus(r.status), waitsOn: runAsJob(r).waitsOn });
    known = new Map(runs.map((r) => [r.run, told(r)]));
    if (first) return;
    for (const r of runs) {
      const was = before.get(r.run)?.status;
      const now = jobStatus(r.status);
      if (was === now && before.get(r.run)?.waitsOn === told(r).waitsOn) continue;
      const event = {
        job: runAsJob(r),
        ...(jobEnded(now) && (was === undefined || !jobEnded(was)) ? { ended: true } : {}),
      };
      for (const listener of [...listeners]) listener(event);
    }
  };
  // one look at a time, each reading the runs when its turn comes: two looks at once, or one with
  // runs read before an earlier look's, would tell a change twice
  let looking = Promise.resolve();
  const look = () => {
    looking = looking
      .then(async () => observe(await (await server()).jobRuns()))
      .catch((e) => console.error(`${ID}: its runs' changes were not told:`, e));
    return looking;
  };
  /** The caller at `run`: undefined where a rule hides it, or no such run. */
  const at = async (run: string, caller: string | undefined) => {
    const member = memberFor(scope, caller);
    if (!member) return undefined;
    return onRun(f, workspace, member, run).catch(() => undefined);
  };
  const source: JobSource = {
    fragment: ID,
    async list(o) {
      const member = memberFor(scope, o?.caller);
      const s = await server();
      const runs = await s.jobRuns(member?.who);
      void look();
      return runs.filter((r) => member?.at(runUri(r.process, r.run)) !== "hidden").map(runAsJob);
    },
    async get(run, o) {
      const who = o?.caller ? await at(run, o.caller) : undefined;
      if (o?.caller && !who) return undefined;
      const s = await server();
      const read = await (who
        ? s.jobRun(who, run, Number(o?.since ?? 0))
        : s.jobRun({ user: "", level: "admin" }, run, Number(o?.since ?? 0))
      ).catch(() => undefined);
      if (!read) return undefined;
      void look();
      const { log, stamp, ...r } = read;
      return { ...runAsJob(r), log, stamp };
    },
    async cancel(run, o) {
      const who = await at(run, o?.caller);
      // a caller the run is hidden from (or no such run) cancels nothing: never as an admin
      if (o?.caller && !who) throw new RangeError(`No run ${run}`);
      const s = await server();
      // the fragment's own cancel: the engine's, as the caller (the runtime's own work: as an admin)
      const ended = await s.cancel(who ?? { user: "", level: "admin" }, run);
      await refresh(workspace);
      await look();
      const job = (await s.jobRuns()).find((r) => r.run === ended.run);
      if (!job) throw new RangeError(`No run ${run}`);
      return runAsJob(job);
    },
    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  notifiers.set(workspace, () => look());
  const stop = workspace.require(Jobs).provide(source);
  return () => {
    stop();
    notifiers.delete(workspace);
  };
}
