// A run's debugger reloads only for its own run (statewalker-platform#554): an act on one run
// announces `RunsChanged` with that run, and each debugger panel's type reloads for a change of
// its own run, or of every run (no `run`: a timer). Before, every open panel of every debugger
// read the engine again on each act (ten `debugRead`s per debugger), and the acting panel's
// reply queued behind them, so a Cancel cost O(open debuggers). Counted here, not timed.

import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { afterEach, expect, test } from "vitest";
import { CancelRun, DEBUGGER_PANEL_NAMES, OpenDebugger, StartRun } from "../src/api.js";
import { server } from "../src/server.js";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

/** The `debugRead`s the server part answered, by target (a run's id, or a process's name). */
const reads: string[] = [];
const debugRead = server.debugRead;
server.debugRead = (async (ctx: Json, who: Json, target: Json, panel: Json) => {
  reads.push(target.run ?? target.process);
  return debugRead(ctx, who, target, panel);
}) as typeof debugRead;
afterEach(() => {
  reads.length = 0;
  announced.length = 0;
});

const fsmProcess = await fragmentPackage(new URL("..", import.meta.url));

/** Waits until no `debugRead` came for a while: every reload scheduled has run. */
async function quiet() {
  let seen = -1;
  while (seen !== reads.length) {
    seen = reads.length;
    await new Promise((r) => setTimeout(r, 40));
  }
}

test("a Cancel reloads its own run's debugger only: its reads stay flat as open debuggers grow", async () => {
  const app = await testApplication([l10n, workbench, fsmProcess], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  const runs: string[] = [];
  /** Starts a run that waits for a person, and opens its debugger. */
  const debugged = async () => {
    const { run: id } = await run(StartRun, { process: "review", params: { title: "Q4" } });
    await run(OpenDebugger, { run: id });
    runs.push(id);
    return id;
  };
  /** The `debugRead`s a Cancel of `id` causes, by whose debugger reads: its own, or another's. */
  const cancel = async (id: string) => {
    await quiet();
    reads.length = 0;
    await run(CancelRun, { run: id });
    await quiet();
    return reads.map((target) => (target === id ? "own" : "other"));
  };

  const first = await cancel(await debugged()); // one debugger open
  // each panel of its own debugger read again, nobody else's
  expect(new Set(first)).toEqual(new Set(["own"]));
  expect(first.length % DEBUGGER_PANEL_NAMES.length).toBe(0);
  await debugged();
  const third = await debugged();
  expect(await cancel(third)).toEqual(first); // three open: the same reads
  app.sleep();
});

/** The runs the alarm announced, in order. */
const announced: string[] = [];
const alarm = server.alarm;
server.alarm = (async (ctx: Json) =>
  alarm(
    new Proxy(ctx, {
      get: (target, key) =>
        key === "emit"
          ? (event: Json) => {
              announced.push(event?.payload?.run);
              return target.emit(event);
            }
          : Reflect.get(target, key),
    }),
  )) as typeof alarm;

test("a timer that moves a run on to a state waiting for nobody announces that run's change", async () => {
  const app = await testApplication([l10n, workbench, fsmProcess], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  // doze: two timers in a row, a second each. The first moves the run from Doze to Sleep, still
  // running and waiting for nobody, so its index entry is unchanged; the second ends it.
  const { run: id } = await run(StartRun, { process: "doze", params: {} });
  const until = Date.now() + 8_000;
  while (Date.now() < until && announced.filter((r) => r === id).length < 2)
    await new Promise((r) => setTimeout(r, 40));
  expect(announced.filter((r) => r === id)).toEqual([id, id]);
  app.sleep();
}, 10_000);
