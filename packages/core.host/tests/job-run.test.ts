// A job's run and the reports it sends its fragment's instance (job-run.ts): no step repeats them,
// so an instance that starts anew meanwhile must not end the job (#830).

import type { WorkflowStep } from "@statewalker/core.sdk";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type JobReport, jobRun } from "../src/job-run.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const step = {
  do: (_name: string, a: unknown, b?: unknown) => ((b ?? a) as () => unknown)(),
  sleep: async () => {},
} as unknown as WorkflowStep;

const waitsThenGreets = async (_job: unknown, steps: WorkflowStep) => {
  await steps.sleep("wait", 10);
  return steps.do("greet", async () => "hello");
};

test("a report that fails once is sent again, and the job goes on", async () => {
  const kept: JobReport[] = [];
  let calls = 0;
  const report = async (r: JobReport) => {
    if (++calls % 2) throw new Error("the instance was reset");
    kept.push(r);
    return { cancelled: false };
  };
  const done = jobRun("j", report, step, waitsThenGreets);
  await vi.runAllTimersAsync();
  expect(await done).toBe("hello");
  expect(kept.flatMap((r) => r.status ?? [])).toEqual([
    "running",
    "waiting",
    "running",
    "complete",
  ]);
});

test("an instance that never answers ends the run with its error", async () => {
  const report = vi.fn(async () => {
    throw new Error("gone");
  });
  const done = expect(jobRun("j", report, step, waitsThenGreets)).rejects.toThrow("gone");
  await vi.runAllTimersAsync();
  await done;
  // the first report and the one of how it ended, four times each
  expect(report).toHaveBeenCalledTimes(8);
});

test("the engine's own end of a run is not reported again", async () => {
  const report = vi.fn(async () => {
    throw new Error("WorkflowAbortedError: superseded");
  });
  await expect(jobRun("j", report, step, waitsThenGreets)).rejects.toThrow("superseded");
  expect(report).toHaveBeenCalledTimes(1);
});

test("one cancelled while its host was down can undo what it began; one that never ran does not", async () => {
  const undone: string[] = [];
  const run = async (_job: unknown, steps: WorkflowStep) => {
    try {
      return await steps.do("greet", async () => undone.push("it ran"));
    } catch (e) {
      undone.push("undone");
      throw e;
    }
  };
  for (const began of [false, true]) {
    const ends: JobReport[] = [];
    const report = async (r: JobReport) => {
      ends.push(r);
      return { cancelled: true, ...(began ? { began } : {}) };
    };
    await expect(jobRun("j", report, step, run)).rejects.toThrow("was cancelled");
    expect(undone).toEqual(began ? ["undone"] : []);
    expect(ends.at(-1)).toEqual({ status: "cancelled" });
  }
});
