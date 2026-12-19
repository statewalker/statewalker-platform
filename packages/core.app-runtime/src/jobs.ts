// The platform's jobs on the app runtime (statewalker/statewalker-root#880; ADR jobs-as-workflows,
// decision 5; the contract is core.kernel's jobs.ts). Three parts, one per place a job lives:
//
//   JobIndex   the app runtime's index (its cell's table `_jobs`): id → fragment, Workflow,
//              starter, agent mark, title, status, progress; what the `Jobs` adapter lists, and
//              where a cancel is routed from. It tells its listeners every change.
//   JobStore   the fragment instance's part (its cell's tables `_job` and `_job_log`), keyed by the
//              Workflow instance's id: the progress, the log lines with their stamps, the result,
//              and whether a cancel was recorded.
//   jobRun     a Workflow run started as a job (`env.job`): it reports to its fragment's instance
//              (which keeps it, and tells the index), polls a recorded cancel while a step runs (its
//              abort signal), starts no step once cancelled, says while it waits on a person
//              (`job.waitOn`: `JobInfo.waitsOn`), and reports how the run ended.
//
// And the fragments' own jobs (`JobSources`, statewalker/statewalker-root#885): a fragment whose
// jobs are not its Workflows (an FSM process run) provides them to the `Jobs` adapter as a
// `JobSource`; the adapter lists, reads and cancels them beside the index's, by the same rules.

import { AuthError } from "@statewalker/core.access";
import {
  JobCancelled,
  type JobDetail,
  type JobEvent,
  type JobHandle,
  type JobInfo,
  type JobLogLine,
  type JobProgress,
  type JobSource,
  type JobStatus,
  type JobWaitsOn,
  jobEnded,
  jobWaitsOn,
  sourceJobId,
  type WorkflowStep,
  type WorkflowStepConfig,
} from "@statewalker/core.kernel";

interface Sql {
  exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] };
}

/** What a job's run reports to its fragment's instance: a status, progress, a log line, how it
 * ended. An empty report asks only whether a cancel was recorded. */
export interface JobReport {
  status?: JobStatus;
  progress?: JobProgress;
  /** It waits on a person now (a kind), or no more (null). */
  waitsOn?: JobWaitsOn | null;
  log?: string;
  output?: unknown;
  error?: string;
}

/** What the index takes from a report: what a job's status line shows. */
export interface JobPatch {
  status?: JobStatus;
  progress?: JobProgress;
  /** It waits on a person now (a kind), or no more (null). */
  waitsOn?: JobWaitsOn | null;
  error?: string;
  cancelling?: boolean;
  /** A log line came: the job changed though nothing here did. */
  logged?: boolean;
}

/** A job as its fragment's instance has it: its progress, its log after a stamp, its result. */
export interface JobRecord {
  /** Who started it and what it is, as its instance recorded at the start (`JobStore.open`);
   * absent for an id the instance never started: the runtime refuses it. */
  job?: Pick<NewJob, "workflow" | "title" | "starter" | "agent">;
  /** Where its run last said it stands. */
  status?: JobStatus;
  progress?: JobProgress;
  /** Whose answer its run waits on now. */
  waitsOn?: JobWaitsOn;
  log: JobLogLine[];
  stamp: number;
  output?: unknown;
  error?: string;
  cancelled: boolean;
}

/** How many log lines an instance keeps of a job: the last ones. */
export const JOB_LOG_LINES = 1000;

const num = (v: unknown) => (v === null || v === undefined ? undefined : Number(v));
const json = (v: unknown) => (v === null || v === undefined ? undefined : JSON.parse(String(v)));

/** Adds column `name` (of `type`) to `table` made before it had it (a store or an index kept
 * across an upgrade). */
function addColumn(sql: Sql, table: string, name: string, type: string) {
  const has = sql
    .exec(`PRAGMA table_info(${table})`)
    .toArray()
    .some((c) => c.name === name);
  if (!has) sql.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
}

/** A job's progress as reported: numbers only. */
export function progressOf(p: JobProgress | undefined): JobProgress | undefined {
  if (!p || !Number.isFinite(Number(p.done))) return undefined;
  const total = Number(p.total);
  return { done: Number(p.done), ...(Number.isFinite(total) ? { total } : {}) };
}

// ---- the fragment instance's part --------------------------------------------------------------

export class JobStore {
  #sql: Sql;
  #ready = false;
  constructor(sql: Sql) {
    this.#sql = sql;
  }

  #init() {
    if (this.#ready) return;
    this.#sql.exec(
      `CREATE TABLE IF NOT EXISTS _job (id TEXT PRIMARY KEY, done REAL, total REAL,
        cancelled INTEGER NOT NULL DEFAULT 0, stamp INTEGER NOT NULL DEFAULT 0, output TEXT,
        error TEXT, workflow TEXT, title TEXT, starter TEXT, agent TEXT, status TEXT,
        waits_on TEXT)`,
    );
    addColumn(this.#sql, "_job", "waits_on", "TEXT");
    this.#sql.exec(
      `CREATE TABLE IF NOT EXISTS _job_log (id TEXT NOT NULL, stamp INTEGER NOT NULL,
        at INTEGER NOT NULL, text TEXT NOT NULL, PRIMARY KEY (id, stamp))`,
    );
    this.#ready = true;
  }

  #row(id: string) {
    this.#init();
    this.#sql.exec("INSERT OR IGNORE INTO _job (id) VALUES (?)", id);
    return this.#sql.exec("SELECT * FROM _job WHERE id = ?", id).toArray()[0] ?? {};
  }

  /** Records a job this instance starts: who started it and what it is, what the app runtime's
   * index reads (never what a caller of the index says). */
  open(id: string, job: Pick<NewJob, "workflow" | "title" | "starter" | "agent">): void {
    this.#row(id);
    this.#sql.exec(
      "UPDATE _job SET workflow = ?, title = ?, starter = ?, agent = ?, status = 'queued' WHERE id = ?",
      String(job.workflow),
      String(job.title ?? ""),
      String(job.starter ?? ""),
      job.agent ? String(job.agent) : null,
      id,
    );
  }

  /** Keeps what a run reports; whether a cancel was recorded. */
  report(id: string, r: JobReport): boolean {
    const row = this.#row(id);
    if (r.status) this.#sql.exec("UPDATE _job SET status = ? WHERE id = ?", r.status, id);
    if (r.waitsOn !== undefined)
      this.#sql.exec(
        "UPDATE _job SET waits_on = ? WHERE id = ?",
        jobWaitsOn(r.waitsOn) ?? null,
        id,
      );
    const progress = progressOf(r.progress);
    if (progress)
      this.#sql.exec(
        "UPDATE _job SET done = ?, total = ? WHERE id = ?",
        progress.done,
        progress.total ?? null,
        id,
      );
    if (r.log !== undefined) {
      const stamp = Number(row.stamp ?? 0) + 1;
      this.#sql.exec("UPDATE _job SET stamp = ? WHERE id = ?", stamp, id);
      this.#sql.exec(
        "INSERT INTO _job_log (id, stamp, at, text) VALUES (?, ?, ?, ?)",
        id,
        stamp,
        Date.now(),
        String(r.log),
      );
      this.#sql.exec("DELETE FROM _job_log WHERE id = ? AND stamp <= ?", id, stamp - JOB_LOG_LINES);
    }
    if (r.status === "complete" && r.output !== undefined)
      this.#sql.exec("UPDATE _job SET output = ? WHERE id = ?", JSON.stringify(r.output), id);
    if (r.error !== undefined)
      this.#sql.exec("UPDATE _job SET error = ? WHERE id = ?", String(r.error), id);
    return Number(row.cancelled ?? 0) === 1;
  }

  /** Records a cancel: the run's next report sees it. */
  cancel(id: string): void {
    this.#row(id);
    this.#sql.exec("UPDATE _job SET cancelled = 1 WHERE id = ?", id);
  }

  /** The job, its log after stamp `since`. */
  read(id: string, since = 0): JobRecord {
    this.#init();
    // read only: an id never started leaves no row behind
    const row = this.#sql.exec("SELECT * FROM _job WHERE id = ?", String(id)).toArray()[0] ?? {};
    const log = this.#sql
      .exec(
        "SELECT stamp, at, text FROM _job_log WHERE id = ? AND stamp > ? ORDER BY stamp",
        id,
        Number(since) || 0,
      )
      .toArray()
      .map((l) => ({ stamp: Number(l.stamp), at: Number(l.at), text: String(l.text) }));
    const done = num(row.done);
    const total = num(row.total);
    const output = json(row.output);
    return {
      ...(row.workflow
        ? {
            job: {
              workflow: String(row.workflow),
              title: String(row.title ?? ""),
              starter: String(row.starter ?? ""),
              ...(row.agent ? { agent: String(row.agent) } : {}),
            },
          }
        : {}),
      ...(row.status ? { status: String(row.status) as JobStatus } : {}),
      ...(jobWaitsOn(row.waits_on) ? { waitsOn: jobWaitsOn(row.waits_on) } : {}),
      ...(done !== undefined
        ? { progress: { done, ...(total !== undefined ? { total } : {}) } }
        : {}),
      log,
      stamp: Number(row.stamp ?? 0),
      ...(output !== undefined ? { output } : {}),
      ...(row.error ? { error: String(row.error) } : {}),
      cancelled: Number(row.cancelled ?? 0) === 1,
    };
  }
}

// ---- the app runtime's index -------------------------------------------------------------------

/** A new job, as its fragment's instance records it. */
export interface NewJob {
  id: string;
  fragment: string;
  workflow: string;
  title: string;
  starter: string;
  agent?: string;
}

export class JobIndex {
  #sql: Sql;
  #ready = false;
  #listeners = new Set<(event: JobEvent) => void>();
  constructor(sql: Sql) {
    this.#sql = sql;
  }

  #init() {
    if (this.#ready) return;
    this.#sql.exec(
      `CREATE TABLE IF NOT EXISTS _jobs (id TEXT PRIMARY KEY, fragment TEXT NOT NULL,
        workflow TEXT NOT NULL, title TEXT NOT NULL, starter TEXT NOT NULL, agent TEXT,
        status TEXT NOT NULL, cancelling INTEGER NOT NULL DEFAULT 0, done REAL, total REAL,
        error TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL, ended INTEGER,
        waits_on TEXT)`,
    );
    addColumn(this.#sql, "_jobs", "waits_on", "TEXT");
    this.#ready = true;
  }

  #info(row: Record<string, unknown>): JobInfo {
    const done = num(row.done);
    const total = num(row.total);
    const status = String(row.status) as JobStatus;
    return {
      id: String(row.id),
      fragment: String(row.fragment),
      workflow: String(row.workflow),
      title: String(row.title),
      starter: String(row.starter),
      ...(row.agent ? { agent: String(row.agent) } : {}),
      status,
      ...(Number(row.cancelling) === 1 && !jobEnded(status) ? { cancelling: true } : {}),
      ...(jobWaitsOn(row.waits_on) && !jobEnded(status)
        ? { waitsOn: jobWaitsOn(row.waits_on) }
        : {}),
      ...(done !== undefined
        ? { progress: { done, ...(total !== undefined ? { total } : {}) } }
        : {}),
      ...(row.error ? { error: String(row.error) } : {}),
      created: Number(row.created),
      updated: Number(row.updated),
      ...(row.ended ? { ended: Number(row.ended) } : {}),
    };
  }

  get(id: string): JobInfo | undefined {
    this.#init();
    const row = this.#sql.exec("SELECT * FROM _jobs WHERE id = ?", String(id)).toArray()[0];
    return row ? this.#info(row) : undefined;
  }

  /** Every job, newest first. */
  all(): JobInfo[] {
    this.#init();
    return this.#sql
      .exec("SELECT * FROM _jobs ORDER BY created DESC, rowid DESC")
      .toArray()
      .map((r) => this.#info(r));
  }

  record(job: NewJob): JobInfo {
    this.#init();
    const now = Date.now();
    this.#sql.exec(
      `INSERT OR IGNORE INTO _jobs (id, fragment, workflow, title, starter, agent, status,
        created, updated) VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?)`,
      String(job.id),
      String(job.fragment),
      String(job.workflow),
      String(job.title ?? ""),
      String(job.starter ?? ""),
      job.agent ? String(job.agent) : null,
      now,
      now,
    );
    const info = this.get(job.id) as JobInfo;
    this.#emit({ job: info });
    return info;
  }

  /** Applies a change; an ended job keeps how it ended. Its event says whether it ended now. */
  update(id: string, patch: JobPatch): JobInfo | undefined {
    const before = this.get(id);
    if (!before) return undefined;
    const ended = before.ended !== undefined;
    const now = Date.now();
    const progress = progressOf(patch.progress);
    if (progress)
      this.#sql.exec(
        "UPDATE _jobs SET done = ?, total = ? WHERE id = ?",
        progress.done,
        progress.total ?? null,
        id,
      );
    if (patch.cancelling && !ended)
      this.#sql.exec("UPDATE _jobs SET cancelling = 1 WHERE id = ?", id);
    if (patch.waitsOn !== undefined && !ended)
      this.#sql.exec(
        "UPDATE _jobs SET waits_on = ? WHERE id = ?",
        jobWaitsOn(patch.waitsOn) ?? null,
        id,
      );
    const status = patch.status;
    const ends = !ended && status !== undefined && jobEnded(status);
    if (!ended && status) {
      // the run reports "running" again after a cancelled wait resumed: a cancel stays
      this.#sql.exec(
        `UPDATE _jobs SET status = ?, ended = ? WHERE id = ?`,
        status,
        ends ? now : null,
        id,
      );
      if (patch.error !== undefined)
        this.#sql.exec("UPDATE _jobs SET error = ? WHERE id = ?", String(patch.error), id);
    }
    this.#sql.exec("UPDATE _jobs SET updated = ? WHERE id = ?", now, id);
    const job = this.get(id) as JobInfo;
    this.#emit({ job, ...(ends ? { ended: true } : {}) });
    return job;
  }

  onChange(listener: (event: JobEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  #emit(event: JobEvent) {
    for (const listener of [...this.#listeners])
      try {
        listener(event);
      } catch (e) {
        console.error("A job's listener failed:", e);
      }
  }
}

/** Who acts on a job: the caller's user, level and agent; undefined for the runtime's own work. */
export interface JobCaller {
  user: string;
  level: string;
  agent?: string;
}

/** Whether `who` sees `job`: its starter (an agent: its user's jobs), an admin all of them. */
export const seesJob = (job: JobInfo, who: JobCaller | undefined) =>
  !who || job.starter === who.user || (who.level === "admin" && who.agent === undefined);

/** Whether `who` may cancel `job`: an agent its own only; a person their own, an admin any. */
export const cancelsJob = (job: JobInfo, who: JobCaller | undefined) =>
  !who ||
  (who.agent !== undefined
    ? job.starter === who.user && job.agent === who.agent
    : job.starter === who.user || who.level === "admin");

// ---- the fragments' own jobs -------------------------------------------------------------------

/** The jobs fragments provide (`JobSource`) beside the index's, for the `Jobs` adapter: each job
 * named `<fragment>:<id>`, seen and cancelled by the index's rules (`seesJob`, `cancelsJob`) on
 * the starter and agent its source answers, after the source's own (it acts for the caller too).
 * A source that fails to list is logged and left out: the other jobs are still listed. */
export class JobSources {
  #sources = new Map<string, JobSource>();
  #listeners = new Set<(event: JobEvent) => void>();

  /** Adds `source` as fragment `owner`'s (one per fragment: a later one replaces it): the
   * runtime names the owner (the fragment whose `start` runs), and the source's own `fragment`
   * is read no more. Returns what removes it. */
  provide(source: JobSource, owner: string = source.fragment): () => void {
    const fragment = String(owner);
    if (!fragment || fragment.includes(":"))
      throw new RangeError(`Not a fragment's id: ${JSON.stringify(fragment)}`);
    this.#sources.set(fragment, source);
    const off =
      source.onChange?.((event) => {
        if (this.#sources.get(fragment) !== source) return;
        this.#emit({
          job: this.#info(fragment, event.job),
          ...(event.ended ? { ended: true } : {}),
        });
      }) ?? (() => {});
    return () => {
      off();
      if (this.#sources.get(fragment) === source) this.#sources.delete(fragment);
    };
  }

  /** A source's job as the index names it; its wait on a person only a kind the index knows, and
   * none once it ended. */
  #info<J extends Omit<JobInfo, "fragment">>(fragment: string, job: J): J & JobInfo {
    const { waitsOn, ...rest } = job;
    const waits = jobEnded(String(job.status)) ? undefined : jobWaitsOn(waitsOn);
    return {
      ...(rest as J),
      ...(waits ? { waitsOn: waits } : {}),
      id: sourceJobId(fragment, String(job.id)),
      fragment,
    };
  }

  /** The source of `id` and its own id there; undefined for an id no source names. */
  #route(id: string) {
    const at = String(id).indexOf(":");
    if (at < 0) return undefined;
    const fragment = id.slice(0, at);
    const source = this.#sources.get(fragment);
    return source ? { fragment, source, own: id.slice(at + 1) } : undefined;
  }

  /** Whether `id` names a source's job (a source provided now). */
  has(id: string): boolean {
    return this.#route(id) !== undefined;
  }

  /** Every source's jobs `who` sees. */
  async list(caller: string | undefined, who: JobCaller | undefined): Promise<JobInfo[]> {
    const lists = await Promise.all(
      [...this.#sources].map(async ([fragment, source]) => {
        try {
          return (await source.list(caller ? { caller } : {}))
            .map((job) => this.#info(fragment, job))
            .filter((job) => seesJob(job, who));
        } catch (e) {
          console.error(`${fragment}: its jobs were not listed:`, e);
          return [];
        }
      }),
    );
    return lists.flat();
  }

  /** A source's job `who` sees, its log after `since`; a 404 for one they do not see. */
  async get(
    id: string,
    caller: string | undefined,
    who: JobCaller | undefined,
    since = 0,
  ): Promise<JobDetail> {
    const route = this.#route(id);
    const got = route
      ? await route.source.get(route.own, { ...(caller ? { caller } : {}), since })
      : undefined;
    // the job asked for, and no other: a source answering another id answers nothing
    const job =
      got && route && String(got.id) === route.own ? this.#info(route.fragment, got) : undefined;
    if (!job || !seesJob(job, who)) throw new AuthError(404, `No job ${id}`, who?.user);
    return job;
  }

  /** Cancels a source's job: a 404 for one `who` does not see, a 403 for one they may not cancel;
   * one that ended stays as it ended. */
  async cancel(
    id: string,
    caller: string | undefined,
    who: JobCaller | undefined,
  ): Promise<JobInfo> {
    const job = await this.get(id, caller, who, Number.MAX_SAFE_INTEGER);
    if (!cancelsJob(job, who))
      throw new AuthError(403, `${who?.user} may not cancel job ${id}`, who?.user);
    const { log: _, stamp: __, output: ___, ...info } = job;
    if (info.ended !== undefined || jobEnded(info.status)) return info;
    const route = this.#route(id);
    if (!route) throw new AuthError(404, `No job ${id}`, who?.user);
    return this.#info(
      route.fragment,
      await route.source.cancel(route.own, caller ? { caller } : {}),
    );
  }

  /** Hears the sources' jobs' changes; returns what stops it. */
  onChange(listener: (event: JobEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  #emit(event: JobEvent) {
    for (const listener of [...this.#listeners])
      try {
        listener(event);
      } catch (e) {
        console.error("A job's listener failed:", e);
      }
  }
}

// ---- a run started as a job ----------------------------------------------------------------------

/** How often a running step asks whether its job was cancelled (ms). */
export const JOB_POLL = 250;

/** What a step whose job was cancelled before it ran (or while it ran, when it threw) stores as
 * its result: the run throws `JobCancelled` there, now and when replayed. */
const CANCELLED = { "statewalker.job": "cancelled" };
const isCancelled = (v: unknown) =>
  typeof v === "object" &&
  v !== null &&
  (v as Record<string, unknown>)["statewalker.job"] === "cancelled";

/** The engine's own end of a run (a run superseded, resting until its wait ends, terminated):
 * not how the job ended. Across RPC its name survives only in its message (as the engine's own
 * NonRetryableError check reads it). */
const isEngineAbort = (e: unknown) =>
  (e as Error | undefined)?.name === "WorkflowAbortedError" ||
  String((e as Error | undefined)?.message).startsWith("WorkflowAbortedError");

const messageOf = (e: unknown) => String((e as Error | undefined)?.message ?? e);

/** Runs `run` as job `id`: its `job` handle (progress, log, the cancel's signal) and its steps,
 * which start none once a cancel is recorded; reports how it runs and ends through `report`. */
export async function jobRun(
  id: string,
  report: (r: JobReport) => Promise<{ cancelled: boolean }>,
  step: WorkflowStep,
  run: (job: JobHandle, step: WorkflowStep) => Promise<unknown>,
): Promise<unknown> {
  const controller = new AbortController();
  const { signal } = controller;
  const send = async (r: JobReport) => {
    const { cancelled } = await report(r);
    if (cancelled && !signal.aborted) controller.abort(new JobCancelled(id));
  };
  const job: JobHandle = {
    id,
    signal,
    progress: (p) => send({ progress: progressOf(p) ?? { done: 0 } }),
    log: (text) => send({ log: String(text) }),
    async waitOn(kind, wait) {
      const waits = jobWaitsOn(kind);
      if (!waits) throw new RangeError(`Not a person's wait: ${JSON.stringify(kind)}`);
      await send({ waitsOn: waits });
      let out: Awaited<ReturnType<typeof wait>>;
      try {
        out = await wait();
      } catch (e) {
        // the engine rests the run until the person answers: it still waits on them
        if (!isEngineAbort(e)) await send({ waitsOn: null }).catch(() => {});
        throw e;
      }
      await send({ waitsOn: null });
      return out;
    },
  };
  /** Before a step: none starts once cancelled. */
  const guard = async () => {
    if (!signal.aborted) await send({});
    if (signal.aborted) throw new JobCancelled(id);
  };
  const waiting = async <T>(wait: () => Promise<T>): Promise<T> => {
    await guard();
    await send({ status: "waiting" });
    const out = await wait();
    await send({ status: "running" });
    return out;
  };
  const steps: WorkflowStep = {
    async do<T>(name: string, a: unknown, b?: unknown): Promise<T> {
      await guard();
      const fn = (b ?? a) as () => Promise<T>;
      const body = async () => {
        if (signal.aborted) return CANCELLED as T;
        const timer = setInterval(() => void send({}).catch(() => {}), JOB_POLL);
        try {
          return await fn();
        } catch (e) {
          if (signal.aborted) return CANCELLED as T;
          throw e;
        } finally {
          clearInterval(timer);
        }
      };
      const out =
        b === undefined
          ? await step.do<T>(name, body)
          : await step.do<T>(name, a as WorkflowStepConfig, body);
      if (isCancelled(out) || signal.aborted) throw new JobCancelled(id);
      return out;
    },
    sleep: (name, duration) => waiting(() => step.sleep(name, duration)),
    sleepUntil: (name, timestamp) => waiting(() => step.sleepUntil(name, timestamp)),
    waitForEvent: (name, options) => waiting(() => step.waitForEvent(name, options)),
  };
  try {
    await send({ status: "running" });
    if (signal.aborted) throw new JobCancelled(id);
    const output = await run(job, steps);
    if (signal.aborted) throw new JobCancelled(id);
    await send({ status: "complete", output });
    return output;
  } catch (e) {
    if (isEngineAbort(e)) throw e;
    if (
      signal.aborted ||
      (e as Error)?.name === "JobCancelled" ||
      String((e as Error)?.message).startsWith("JobCancelled")
    ) {
      await report({ status: "cancelled" }).catch(() => {});
      throw e;
    }
    await report({ status: "errored", error: messageOf(e) }).catch(() => {});
    throw e;
  }
}
