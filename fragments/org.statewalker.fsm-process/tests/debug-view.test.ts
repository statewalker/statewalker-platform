// A run's debugger as one view (statewalker/statewalker-platform#483): the run's model built from
// its history, and the session the view object holds (the cursor, the pick, the breakpoints, the
// watches), moved by its actions as the process debugger prototype's variant F moves it. Opened
// from the run's view (Debug), on the fragment's test application with the engine running.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { OpenRun, StartRun } from "../src/api.js";

// the fragment with its server part, as a host loads it
const fsmProcess = await fragmentPackage(new URL("..", import.meta.url));

// biome-ignore lint/suspicious/noExplicitAny: the views' models are JSON
type Json = any;

/** Starts `process` and opens its debugger from its run view: the debugger's model, and its
 * actions. */
async function debuggerOf(process: string, params: object = {}) {
  const app = await testApplication([l10n, workbench, fsmProcess], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  const tab = new Subscriber("tab", await app.connect());
  const started = await run(StartRun, { process, params });
  const { surfaceId: runView } = await run(OpenRun, { run: started.run });
  await tab.until(() => tab.model(runView)?.run);
  await tab.act(runView, "debug", {});
  const id = `fsm-debugger-alice-${started.run}`;
  await tab.until(() => tab.model(id)?.run);
  const model = () => tab.model(id) as Json;
  const act = async (name: string, input: object = {}) => {
    await tab.act(id, name, input);
    await tab.until(() => model().run);
  };
  return { id, model, act, run: started.run as string };
}

test("a finished run: its steps below the process root, from before the first step", async () => {
  const { model } = await debuggerOf("Steps");
  const m = model();
  expect(m.run.defs.Steps).toMatchObject({ key: "Steps", label: "Steps" });
  expect(m.run.defs.Steps.children[0]).toMatchObject({ key: "Main", summary: "The steps." });
  expect(m.run.steps.map((s: Json) => [s.event, s.to])).toEqual([
    ["", ["Main", "Prep"]],
    ["go", ["Main", "Inner", "A"]],
    ["a", ["Main", "Inner", "B"]],
    ["b", ["Main", "Final"]],
    ["fin", []],
  ]);
  // b leaves B and Inner, and enters Final
  expect(m.run.steps[3]).toMatchObject({ exited: ["B", "Inner"], entered: ["Final"] });
  expect(m.run.instances.root).toMatchObject({ def: "Steps", ended: "completed" });
  expect(m).toMatchObject({ live: false, cursor: -1, stopReason: "not started", running: false });
}, 60_000);

test("steps, jumps, back and restart move the cursor; a breakpoint stops Continue", async () => {
  const { model, act } = await debuggerOf("Steps");
  await act("stepInto");
  expect(model()).toMatchObject({ cursor: 0, stopReason: "step into" });
  await act("jumpTo", { step: 2 });
  expect(model()).toMatchObject({ cursor: 2, stopReason: "jump" });
  await act("stepBack");
  expect(model().cursor).toBe(1);
  await act("restart");
  expect(model()).toMatchObject({ cursor: -1, stopReason: "not started" });

  await act("toggleBreakpoint", { kind: "state", def: "Steps", target: "Final" });
  expect(model().breakpoints).toEqual([
    expect.objectContaining({ kind: "state", def: "Steps", target: "Final", enabled: true }),
  ]);
  await act("continue");
  expect(model()).toMatchObject({ cursor: 3, stopReason: "breakpoint: state Final" });
  // disabled, it no longer stops: Continue plays to the end
  await act("updateBreakpoint", { id: model().breakpoints[0].id, enabled: false });
  await act("continue");
  expect(model()).toMatchObject({ cursor: 4, stopReason: "end" });
}, 60_000);

test("a breakpoint's condition is read at its step: one that does not hold is passed, one that cannot be read stops", async () => {
  const { model, act } = await debuggerOf("Trio");
  await act("toggleBreakpoint", { kind: "state", def: "Item", target: "Work" });
  const { id } = model().breakpoints[0];
  const passes = model().run.steps.filter(
    (s: Json) => s.entered.includes("Work") && s.instance !== "root",
  );
  expect(passes.length).toBeGreaterThan(1);
  await act("updateBreakpoint", { id, condition: "false" });
  await act("continue");
  expect(model()).toMatchObject({ cursor: model().run.steps.length - 1, stopReason: "end" });
  await act("restart");
  await act("updateBreakpoint", { id, condition: "no such (" });
  await act("continue");
  expect(model()).toMatchObject({ cursor: passes[0].index, stopReason: "breakpoint: state Work" });
}, 60_000);

test("a breakpoint's condition reads its instance's variables by name", async () => {
  const { model, act } = await debuggerOf("greet", { name: "Ann" });
  await act("toggleBreakpoint", { kind: "state", def: "greet", target: "Greet" });
  const { id } = model().breakpoints[0];
  await act("updateBreakpoint", { id, condition: 'name == "Bob"' });
  await act("continue");
  expect(model().stopReason).toBe("end");
  await act("restart");
  await act("updateBreakpoint", { id, condition: 'name == "Ann"' });
  await act("continue");
  expect(model()).toMatchObject({ cursor: 0, stopReason: "breakpoint: state Greet" });
}, 60_000);

test("sub-processes are instances spawned by their parent's step, in the state that spawned them", async () => {
  const { model, act } = await debuggerOf("Trio");
  const m = model();
  expect(Object.keys(m.run.instances).sort()).toEqual(["root", "root.1", "root.2", "root.3"]);
  expect(m.run.instances["root.2"]).toMatchObject({
    def: "Item",
    parent: "root",
    spawnedIn: "Spread",
    spawnedAt: 0,
    ended: "completed",
  });
  expect(m.run.steps[0]).toMatchObject({
    instance: "root",
    to: ["Spread"],
    spawned: ["root.1", "root.2", "root.3"],
  });
  expect(m.run.defs.Trio.children[0]).toMatchObject({ key: "Spread", spawns: "Item" });
  // a pick: the process and a state of it
  await act("select", { instance: "root.2", path: ["Work"] });
  expect(model()).toMatchObject({ pinned: "root.2", selectedPath: ["Work"] });
  // following the execution again (a null field is absent on the wire)
  await act("pin", {});
  expect(model().pinned ?? null).toBeNull();
  expect(model().selectedPath ?? null).toBeNull();
}, 60_000);

test("watches are the focused process's values at the cursor; the Process UI opens the run's view", async () => {
  const { model, act, run } = await debuggerOf("review", { title: "Q4" });
  // a live run waiting on its request: followed at its live edge
  expect(model()).toMatchObject({ live: true, following: true });
  await act("addWatch", { expression: "title" });
  await act("addWatch", { expression: "title +" });
  expect(model().watchValues[0]).toEqual({ expression: "title", value: "Q4" });
  expect(model().watchValues[1].error).toBeTruthy();
  await act("removeWatch", { index: 1 });
  expect(model().watches).toEqual(["title"]);
  // a cursor moved back from the live edge is paused there, whatever the engine does
  expect(model().running).toBe(true);
  await act("stepBack");
  expect(model()).toMatchObject({ following: false, running: false, stopReason: "step back" });
  await act("processUi");
  expect(model().status).toBe("");
  expect(run).toMatch(/^r/);
}, 60_000);

test.each(["Trio", "Crowd", "Batch"])(
  "%s ends once every item it spawned has (#483)",
  async (process) => {
    const app = await testApplication([l10n, workbench, fsmProcess], { owner: "alice" });
    const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
    const tab = new Subscriber("tab", await app.connect());
    const started = await run(StartRun, { process, params: {} });
    const { surfaceId } = await run(OpenRun, { run: started.run });
    await tab.until(() => tab.model(surfaceId)?.run?.status === "completed", 30_000);
    expect(tab.model(surfaceId).run).toMatchObject({ status: "completed", live: false });
  },
  60_000,
);
