// The run loop, behind one small seam (statewalker/statewalker-root#859, the projects ADR's
// decision 11): there is no tasks service now, so builds run here, in the runtime, one at a time
// per (builder, project). When long-running jobs management returns, builders move their runs
// onto it by replacing `localRunner` with a runner over the jobs: nothing else calls a run.

/** One run: what it builds (`key`: one builder over one project), and the work. The work reads
 * what is left to do when it starts (the builds manager's dirty paths), so two submissions while
 * one waits are one run. */
export interface BuildJob {
  key: string;
  run(signal: AbortSignal): Promise<void>;
}

export interface BuildRunner {
  /** Runs `job` once the run of its key in progress ends; while a run of its key waits, `job`
   * joins it. Resolves when the run that covers it ends (rejects with its error). */
  submit(job: BuildJob): Promise<void>;
  /** Whether a run of `key` runs or waits. */
  busy(key: string): boolean;
  /** Stops the runs of `key` between batches: the one running and the one waiting. */
  cancel(key: string): void;
}

interface Slot {
  running?: Promise<void>;
  controller?: AbortController;
  waiting?: { job: BuildJob; done: Promise<void> };
}

/** The in-process runner: one run at a time per key, the next one waiting, joined. */
export function localRunner(): BuildRunner {
  const slots = new Map<string, Slot>();
  const start = (key: string, slot: Slot, job: BuildJob): Promise<void> => {
    const controller = new AbortController();
    slot.controller = controller;
    const running = (async () => job.run(controller.signal))();
    slot.running = running;
    const settle = () => {
      if (slot.running !== running) return;
      slot.running = undefined;
      slot.controller = undefined;
      if (!slot.waiting) slots.delete(key);
    };
    running.then(settle, settle);
    return running;
  };
  return {
    submit(job) {
      const slot = slots.get(job.key) ?? {};
      slots.set(job.key, slot);
      if (slot.waiting) {
        slot.waiting.job = job;
        return slot.waiting.done;
      }
      if (!slot.running) return start(job.key, slot, job);
      const waiting: NonNullable<Slot["waiting"]> = { job, done: Promise.resolve() };
      const after = slot.running.catch(() => {});
      waiting.done = after.then(() => {
        slot.waiting = undefined;
        return start(job.key, slot, waiting.job);
      });
      slot.waiting = waiting;
      return waiting.done;
    },
    busy: (key) => !!(slots.get(key)?.running || slots.get(key)?.waiting),
    cancel(key) {
      slots.get(key)?.controller?.abort();
    },
  };
}
