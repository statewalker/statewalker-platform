// The platform's jobs on the app runtime (statewalker/statewalker-root#880; ADR jobs-as-workflows,
// decision 5; the contract is core.sdk's jobs.ts). Three parts, one per place a job lives:
//
//   JobIndex   the app runtime's index (its cell's table `_jobs`): id → fragment, Workflow,
//              starter, agent mark, title, status, progress; what the `Jobs` adapter lists, and
//              where a cancel is routed from. It tells its listeners every change.
//   JobStore   the fragment instance's part (its cell's tables `_job` and `_job_log`), keyed by the
//              Workflow instance's id: the progress, the log lines with their stamps, the result,
//              and whether a cancel was recorded.
//   jobRun     (job-run.ts) a Workflow run started as a job (`env.job`): it reports to its fragment's instance
//              (which keeps it, and tells the index), polls a recorded cancel while a step runs (its
//              abort signal), starts no step once cancelled, says while it waits on a person
//              (`job.waitOn`: `JobInfo.waitsOn`), and reports how the run ended.
//
// And the fragments' own jobs (`JobSources`, statewalker/statewalker-root#885): a fragment whose
// jobs are not its Workflows (an FSM process run) provides them to the `Jobs` adapter as a
// `JobSource`; the adapter lists, reads and cancels them beside the index's, by the same rules.

import {
  type JobDetail,
  type JobEvent,
  type JobInfo,
  type JobLogLine,
  type JobProgress,
  type JobSource,
  type JobStatus,
  type JobWaitsOn,
  jobEnded,
  jobWaitsOn,
  MAX_JOB_RESOURCES,
  sourceJobId,
} from "@statewalker/core.sdk";
import { AuthError, agentOf, sameAgent } from "@statewalker/core.sdk/access";
import { type JobReport, progressOf } from "./job-run.js";

interface Sql {
  exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] };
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
  job?: Pick<NewJob, "workflow" | "title" | "starter" | "agent" | "resources">;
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
  /** Its run is an instance of the host's Workflow of loaded fragments
   * (statewalker/statewalker-root#983), not of its fragment's own. */
  loaded?: true;
}

/** How many log lines an instance keeps of a job: the last ones. */
export const JOB_LOG_LINES = 1000;

const num = (v: unknown) => (v === null || v === undefined ? undefined : Number(v));
const json = (v: unknown) => (v === null || v === undefined ? undefined : JSON.parse(String(v)));

/** The URIs a job names, to store: none, as no column value. */
const resourcesColumn = (resources: readonly string[] | undefined) =>
  resources?.length ? JSON.stringify(resources.slice(0, MAX_JOB_RESOURCES).map(String)) : null;
const resourcesOf = (row: Record<string, unknown>) =>
  row.resources ? { resources: json(row.resources) as string[] } : {};

/** Adds column `name` (of `type`) to `table` made before it had it (a store or an index kept
 * across an upgrade). */
function addColumn(sql: Sql, table: string, name: string, type: string) {
  const has = sql
    .exec(`PRAGMA table_info(${table})`)
    .toArray()
    .some((c) => c.name === name);
  if (!has) sql.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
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
    addColumn(this.#sql, "_job", "loaded", "INTEGER");
    addColumn(this.#sql, "_job", "resources", "TEXT");
    this.#sql.exec(
      `CREATE TABLE IF NOT EXISTS _job_log (id TEXT NOT NULL, stamp INTEGER NOT NULL,
        at INTEGER NOT NULL, text TEXT NOT NULL, PRIMARY KEY (id, stamp))`,
    );
    this.#ready = true;
  }

  #initInstances() {
    this.#sql.exec(
      `CREATE TABLE IF NOT EXISTS _workflow_instance (workflow TEXT NOT NULL, id TEXT NOT NULL,
        loaded INTEGER NOT NULL, PRIMARY KEY (workflow, id))`,
    );
  }

  #row(id: string) {
    this.#init();
    this.#sql.exec("INSERT OR IGNORE INTO _job (id) VALUES (?)", id);
    return this.#sql.exec("SELECT * FROM _job WHERE id = ?", id).toArray()[0] ?? {};
  }

  /** Records a job this instance starts: who started it and what it is, what the app runtime's
   * index reads (never what a caller of the index says). `loaded`: its fragment's code is loaded
   * at run time. */
  open(
    id: string,
    job: Pick<NewJob, "workflow" | "title" | "starter" | "agent" | "resources">,
    loaded = false,
  ): void {
    this.#row(id);
    this.#sql.exec(
      "UPDATE _job SET workflow = ?, title = ?, starter = ?, agent = ?, loaded = ?, resources = ?, status = 'queued' WHERE id = ?",
      String(job.workflow),
      String(job.title ?? ""),
      String(job.starter ?? ""),
      job.agent ? String(job.agent) : null,
      loaded ? 1 : null,
      resourcesColumn(job.resources),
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

  /** Records Workflow instances this fragment creates that are no jobs, so that what its app
   * runtime is made of can be listed (`instances`): an engine lists none. */
  created(workflow: string, ids: readonly string[], loaded = false): void {
    this.#initInstances();
    for (const id of ids)
      this.#sql.exec(
        "INSERT OR REPLACE INTO _workflow_instance (workflow, id, loaded) VALUES (?, ?, ?)",
        workflow,
        id,
        loaded ? 1 : 0,
      );
  }

  /** Every Workflow instance this fragment started, jobs or not. One whose start failed, or that
   * its engine dropped since, is listed too. */
  instances(): { workflow: string; id: string; loaded: boolean }[] {
    this.#init();
    this.#initInstances();
    return this.#sql
      .exec(
        `SELECT workflow, id, loaded FROM _job WHERE workflow IS NOT NULL
         UNION ALL SELECT workflow, id, loaded FROM _workflow_instance ORDER BY workflow, id`,
      )
      .toArray()
      .map((r) => ({
        workflow: String(r.workflow),
        id: String(r.id),
        loaded: Number(r.loaded ?? 0) === 1,
      }));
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
              ...resourcesOf(row),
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
      ...(Number(row.loaded ?? 0) === 1 ? { loaded: true as const } : {}),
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
  /** The files and folders it works on. */
  resources?: readonly string[];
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
    addColumn(this.#sql, "_jobs", "resources", "TEXT");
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
      ...resourcesOf(row),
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
      `INSERT OR IGNORE INTO _jobs (id, fragment, workflow, title, starter, agent, resources,
        status, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?)`,
      String(job.id),
      String(job.fragment),
      String(job.workflow),
      String(job.title ?? ""),
      String(job.starter ?? ""),
      job.agent ? String(job.agent) : null,
      resourcesColumn(job.resources),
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

/** Whether `who` sees `job`: its starter (an agent: its user's jobs), an admin all of them. An agent
 * held to chosen files (`withinFiles`) sees the jobs it started under the same files alone: another's
 * title, log and error may tell of the rest. */
export const seesJob = (job: JobInfo, who: JobCaller | undefined) =>
  !who ||
  (job.starter === who.user && (!isHeld(who.agent) || sameAgent(job.agent, who.agent))) ||
  (who.level === "admin" && who.agent === undefined);

const isHeld = (agent: string | undefined) =>
  agent !== undefined && agentOf(agent).within.length > 0;

/** Whether `who` may cancel `job`: an agent its own only; a person their own, an admin any. */
export const cancelsJob = (job: JobInfo, who: JobCaller | undefined) =>
  !who ||
  (who.agent !== undefined
    ? job.starter === who.user && sameAgent(job.agent, who.agent)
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
