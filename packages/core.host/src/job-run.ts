// A run started as a job (statewalker/statewalker-root#880; jobs.ts says where the rest of a job
// lives): what a Workflow's run does beside its fragment's code. A module of its own, with nothing
// of the index or the stores: a fragment loaded at run time carries it in its dynamic worker
// (server-facet.ts, statewalker/statewalker-root#983), whose memory counts per fragment.

import {
  JobCancelled,
  type JobHandle,
  type JobProgress,
  type JobStatus,
  type JobWaitsOn,
  jobWaitsOn,
  type WorkflowStep,
  type WorkflowStepConfig,
} from "@statewalker/core.sdk";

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

/** What the instance answers a report: whether a cancel was recorded, and, to one that says the run
 * is running, whether it ran before (its host ended meanwhile). */
export interface JobReportAnswer {
  cancelled: boolean;
  began?: boolean;
}

/** A job's progress as reported: numbers only. */
export function progressOf(p: JobProgress | undefined): JobProgress | undefined {
  if (!p || !Number.isFinite(Number(p.done))) return undefined;
  const total = Number(p.total);
  return { done: Number(p.done), ...(Number.isFinite(total) ? { total } : {}) };
}

/** How often a running step asks whether its job was cancelled (ms). */
export const JOB_POLL = 250;

/** How long to wait before a report that failed is sent again (ms), each time. */
const REPORT_AGAIN = [200, 1000, 3000];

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

/** `report` that is sent again when it fails: it runs in no step, so the engine does not repeat it,
 * and the instance may just be starting anew. A log line whose answer was lost is then there twice. */
const persistent =
  (report: (r: JobReport) => Promise<JobReportAnswer>) =>
  async (r: JobReport): Promise<JobReportAnswer> => {
    for (const wait of REPORT_AGAIN) {
      try {
        return await report(r);
      } catch (e) {
        if (isEngineAbort(e)) throw e;
        await new Promise((done) => setTimeout(done, wait));
      }
    }
    return report(r);
  };

const messageOf = (e: unknown) => String((e as Error | undefined)?.message ?? e);

/** Runs `run` as job `id`: its `job` handle (progress, log, the cancel's signal) and its steps,
 * which start none once a cancel is recorded; reports how it runs and ends through `report`. */
export async function jobRun(
  id: string,
  report: (r: JobReport) => Promise<JobReportAnswer>,
  step: WorkflowStep,
  run: (job: JobHandle, step: WorkflowStep) => Promise<unknown>,
): Promise<unknown> {
  const controller = new AbortController();
  const { signal } = controller;
  const reported = persistent(report);
  const send = async (r: JobReport, by = reported) => {
    const { cancelled, began } = await by(r);
    if (cancelled && !signal.aborted) controller.abort(new JobCancelled(id));
    return { began };
  };
  const job: JobHandle = {
    id,
    signal,
    progress: async (p) => void (await send({ progress: progressOf(p) ?? { done: 0 } })),
    log: async (text) => void (await send({ log: String(text) })),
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
      let again = false;
      const body = async () => {
        // a try that fails at once never polls, and nothing does between two tries
        if (again) await send({}, report).catch(() => {});
        again = true;
        if (signal.aborted) return CANCELLED as T;
        const timer = setInterval(() => void send({}, report).catch(() => {}), JOB_POLL);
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
    const { began } = await send({ status: "running" });
    // one cancelled while its host was down runs up to its first step, which throws: what it has
    // begun before, it can undo
    if (signal.aborted && !began) throw new JobCancelled(id);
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
      await reported({ status: "cancelled" }).catch(() => {});
      throw e;
    }
    await reported({ status: "errored", error: messageOf(e) }).catch(() => {});
    throw e;
  }
}
