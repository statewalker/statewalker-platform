// Runs one test file with Vitest's own runner, inside the Worker it was loaded in, and answers its
// results as plain data. The test file reaches Vitest by `API` on the global object, as it is a
// module of its own (src/bundling.ts).

import * as vitest from "vitest";
import { startTests } from "vitest/internal/browser";
import { API, type RanError, type RanFile, type RanTest, START } from "../src/report.js";
import state from "./state.js";

interface TaskError {
  message?: string;
  stack?: string;
  diff?: string;
}
interface Task {
  type: string;
  name: string;
  mode: string;
  filepath?: string;
  tasks?: Task[];
  result?: { state?: string; duration?: number; errors?: TaskError[] };
}

/** At most this many lines of the console are kept, and characters of each. */
const LINES = 200;
const WIDTH = 2_000;

const errorOf = ({ message, stack, diff }: TaskError): RanError => ({
  message: String(message ?? "Failed"),
  ...(stack ? { stack: String(stack) } : {}),
  ...(diff ? { diff: String(diff) } : {}),
});

/** The tests of `task`, each named with its groups; a file or a group that failed itself is one. */
function flat(task: Task, groups: string[], out: RanTest[]): RanTest[] {
  const own = task.filepath ? [] : [...groups, task.name];
  // one that passed on a retry keeps the errors of the attempts before it
  const errors = task.result?.state === "pass" ? [] : (task.result?.errors ?? []);
  if (!task.tasks || errors.length)
    out.push({
      name: own.join(" > "),
      state: task.result?.state === "pass" ? "pass" : errors.length ? "fail" : "skip",
      ...(task.result?.duration === undefined ? {} : { ms: Math.round(task.result.duration) }),
      ...(errors.length ? { errors: errors.map(errorOf) } : {}),
    });
  for (const child of task.tasks ?? []) flat(child, own, out);
  return out;
}

const shown = (value: unknown) => {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.stack ?? value.message;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
};

/** Runs the file `path`, whose module `load` evaluates; `timeout`: how long a test may take. */
export async function run(
  path: string,
  load: () => Promise<unknown>,
  timeout?: number,
): Promise<RanFile> {
  const { config } = state;
  state.filepath = path;
  if (timeout) config.testTimeout = timeout;
  (globalThis as Record<string, unknown>)[API] = vitest;
  const logs: string[] = [];
  for (const level of ["debug", "log", "info", "warn", "error"] as const)
    console[level] = (...values: unknown[]) => {
      if (logs.length < LINES) logs.push(values.map(shown).join(" ").slice(0, WIDTH));
    };
  const Runner = vitest.TestRunner as unknown as new (c: typeof config) => object;
  const runner = Object.assign(new Runner(config), {
    importFile: load,
    onTaskUpdate() {},
    // its traces, which nobody reads
    _otel: { $: (...args: unknown[]) => (args.at(-1) as (span: object) => unknown)({}) },
  });
  const started = Date.now();
  const files = (await startTests([path], runner as never)) as unknown as Task[];
  return {
    tests: files.flatMap((f) => flat(f, [], [])),
    ms: Date.now() - started,
    start: String((globalThis as Record<string, unknown>)[START] ?? ""),
    logs,
  };
}
