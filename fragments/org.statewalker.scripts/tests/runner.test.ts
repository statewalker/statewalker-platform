// The runner (src/runner.ts) on workerd's own Worker Loader, which ends no Worker: a run given up
// takes no other step.

import { testHost } from "@statewalker/core.host.node/testing";
import type { WorkerCode, WorkerLoader } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import { HARNESS_MODULE, type RunCalls } from "../src/harness.js";
import { runScript } from "../src/runner.js";

const inWorkerd = test.runIf(testHost === "workerd");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs `script`, the source of a function, which counts what it does in `globalThis.beats`. */
async function beating(script: string, time: number) {
  const { env } = await import("cloudflare:workers" as string);
  const loader = env.LOADER as WorkerLoader;
  let id = "";
  /** Tells the Worker's count from outside of the script. */
  const probe = `
export class Beats extends WorkerEntrypoint { beats() { return globalThis.beats ?? 0; } }
`;
  const watched = {
    get: (name: string, load: () => Promise<WorkerCode>) => {
      id = name;
      return loader.get(name, async () => {
        const code = await load();
        const main = `${code.modules[HARNESS_MODULE]}${probe}`;
        return { ...code, modules: { ...code.modules, [HARNESS_MODULE]: main } };
      });
    },
  } as unknown as WorkerLoader;
  const run = runScript({
    loader: watched,
    bundle: `runner-test/${crypto.randomUUID()}`,
    code: async () => `globalThis.beats = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const scripts = { "a.ts": async () => ({ default: ${script} }) };
`,
    file: "a.ts",
    given: { values: {}, secrets: [], withheld: [] },
    time,
    calls: { log: async () => {} } as unknown as RunCalls,
  });
  const beats = (): Promise<number> => {
    const worker = loader.get(id, () => {
      throw new Error("The Worker is gone");
    });
    return (worker.getEntrypoint("Beats") as unknown as { beats(): Promise<number> }).beats();
  };
  return { run, beats };
}

const LOOP = "async () => { for (;;) { globalThis.beats++; await sleep(20); } }";
const CHAIN =
  "() => { const next = () => sleep(20).then(() => globalThis.beats++).then(next); return next(); }";

inWorkerd.each([
  ["stopped", "a loop", LOOP, 60_000],
  ["stopped", "calls that queue the next", CHAIN, 60_000],
  ["over its time", "a loop", LOOP, 500],
])("a run %s does nothing more: %s", async (how, _, script, time) => {
  const { run, beats } = await beating(script, time);
  await sleep(200);
  expect(await beats()).toBeGreaterThan(2);
  if (how === "stopped") run.stop();
  const outcome = await run.done;
  if (how === "stopped") expect(outcome).toEqual({ stopped: true });
  else expect(outcome.error?.message).toMatch(/It took more than/);
  // a step under way ends
  await sleep(200);
  const last = await beats();
  await sleep(500);
  expect(await beats()).toBe(last);
});
