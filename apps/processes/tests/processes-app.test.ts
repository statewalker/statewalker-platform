// The processes application (statewalker-root#792, #645 Q2, #762 step 6): statewalker-fsm's
// explorer and debugger apps as one application on the platform, over the fragment
// org.statewalker.fsm-process. Its end-to-end tests, ported from the apps' suites, are below
// (each named after the test it ports); they run on every host in scripts/scenario.ts too.

import { Subscriber } from "@statewalker/core.host/testing";
import { localHost } from "@statewalker/core.host.node";
import { instanceName } from "@statewalker/core.sdk";
import {
  DownloadFiles,
  ID as FSM,
  ListRuns,
  OpenDebugger,
  OpenRun,
  ShowProcesses,
  ShowRuns,
  StartRun,
} from "@statewalker/fragment.fsm-process/api";
import { WORKBENCH_VIEW } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { processesApp } from "../application.ts";
import { catalog } from "../catalog.ts";
import { archiveFiles } from "../scripts/processes.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

test("the processes application is the workbench, the Jobs views and the FSM process fragment, translated", () => {
  expect(processesApp.id).toBe("org.statewalker.app.processes");
  expect(processesApp.fragments).toEqual([
    "system.l10n",
    "system.workbench",
    "system.help",
    "system.jobs",
    FSM,
  ]);
  expect(catalog.applications.get(processesApp.id)).toBe(processesApp);
  for (const id of processesApp.fragments) expect(catalog.fragments.has(id), id).toBe(true);
  expect(catalog.fragments.has(`${FSM}.l10n`)).toBe(true);
  expect(catalog.fragments.has("system.jobs.l10n")).toBe(true);
});

// ---- the real engine in the fragment's instance (statewalker-root#785) -------------------------

test("a run that sleeps wakes with its app runtime: the instance's alarm, after an eviction", async () => {
  const { h, run } = await processes();
  const napping = await run(StartRun, { process: "nap", params: {} });
  expect(napping).toMatchObject({ process: "nap", status: "running", live: true });
  // its timer is the alarm of the run's own instance (statewalker-root#793), kept by the host
  const instance = `fragment:${instanceName("alice/processes", FSM, napping.run)}`;
  const due = h.alarms()[instance] as number;
  expect(due).toBeGreaterThan(Date.now());
  // every object evicted while it sleeps: the alarm wakes the instance, whose engine fires the timer
  h.sleep();
  await new Promise((resolve) => setTimeout(resolve, due - Date.now()));
  // it fires when it comes: a loaded machine may take a moment more
  for (const end = Date.now() + 10_000; h.alarms()[instance] && Date.now() < end; )
    await new Promise((resolve) => setTimeout(resolve, 50));
  expect(h.alarms()[instance]).toBeUndefined();
  const status = async () =>
    ((await run(ListRuns)) as Json[]).find((r) => r.run === napping.run)?.status;
  const until = Date.now() + 10_000;
  while (Date.now() < until && (await status()) !== "completed")
    await new Promise((resolve) => setTimeout(resolve, 50));
  expect(await status()).toBe("completed");
}, 60_000);

// ---- the explorer's end-to-end tests (statewalker-fsm apps/fsm-process-explorer/test/e2e.test.ts
// and the run-level ones of apps/fsm-process-debugger/test/e2e.test.ts), on the processes
// application in process, on the fragment's own processes: `review` (its title required, one
// approval request) for the apps' Expense, and `greet` (ends at once) for their Hello. Not ported
// yet (#786): the questions and files requests and the file preview, downloads, sub-processes, the
// graph view, the examples, a tab holding a run (Web Locks), and the whole debugger suite.

/** `alice/processes` of the processes application, a tab of hers and her commands. */
async function processes(RT = "alice/processes") {
  const h = localHost(catalog, { debug: true });
  const alice = await h.login("alice");
  const call = async (method: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${alice}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    const json = (await res.json()) as Json;
    if (res.status !== 200) throw new Error(`${res.status} ${JSON.stringify(json)}`);
    return json.value;
  };
  const run = (command: { id: string }, args: object = {}) => call("run", command.id, args);
  await call("create", { id: RT, owner: "alice", application: processesApp.id });
  /** A tab: a new connection to the runtime's view hub (a page load). */
  const tab = async () => new Subscriber("tab", await h.connectWith(alice, RT));
  return { h, run, tab };
}

const LIBRARY = "fsm-processes-alice";
const START = "fsm-start-alice-review";
const RUNS = "fsm-runs-alice";

/** Starts `review` from the library's Start form, as a person does; its run view's id. */
async function startReview(t: Subscriber, title = "Q4 report"): Promise<string> {
  await t.act(LIBRARY, "choose", { process: "review" });
  await t.until(() => t.model(START)?.process);
  await t.write(START, "/draft/title", title);
  const before = new Set(t.stub.surfaceIds());
  expect(await t.act(START, "start")).toEqual({ ok: true });
  const opened = () =>
    t.stub.surfaceIds().find((id: string) => id.startsWith("fsm-run-alice-") && !before.has(id));
  await t.until(() => opened());
  const view = opened() as string;
  await t.until(() => t.model(view)?.run?.status === "running");
  return view;
}

/** Opens the explorer as its page does: Processes and Runs. */
async function explorer(run: (command: { id: string }) => Promise<Json>, t: Subscriber) {
  await run(ShowProcesses);
  await run(ShowRuns);
  await t.until(() => t.model(LIBRARY)?.processes && t.model(RUNS)?.runs);
}

test("lists the library and starts a process from a form generated from its parameter schema", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  await explorer(run, t);
  // statewalker-fsm's apps' processes (Expense, Hello, …) and the fragment's own
  expect(t.model(LIBRARY).processes).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        name: "Expense",
        description: expect.stringMatching(/^Claim an expense/),
      }),
      expect.objectContaining({ name: "Hello" }),
      expect.objectContaining({ name: "greet", description: "Greets someone, then ends" }),
      expect.objectContaining({ name: "nap", description: "Sleeps a second, then ends" }),
      expect.objectContaining({ name: "review", description: "Asks for an approval" }),
    ]),
  );
  // an empty required parameter is refused, and says which
  await t.act(LIBRARY, "choose", { process: "review" });
  await t.until(() => t.model(START)?.process);
  expect(t.model(START).labels.title).toBe("Title (required)");
  await t.act(START, "start");
  await t.until(() => /title/.test(t.model(START).status));
  expect(t.model(RUNS).runs).toEqual([]);
  const view = await startReview(t);
  // the runs list shows it with its open request
  await t.until(() => t.model(RUNS).runs.length === 1);
  expect(t.model(RUNS).runs[0]).toMatchObject({ process: "review", status: "running" });
  expect(t.model(RUNS).runs[0].requests.map((q: Json) => q.message)).toEqual(["Approve this?"]);
  expect(t.model(view).instances[0].path).toEqual(["review", "Approve"]);
}, 60_000);

test("answers requests of every kind: questions, files, approval, with a file preview (the fragment's review: an approval)", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  await explorer(run, t);
  const view = await startReview(t);
  expect(await t.act(view, "answer", { key: "approved", value: true })).toEqual({ ok: true });
  await t.until(() => t.model(view).run.status === "completed");
  expect(t.model(view).requests).toEqual([]);
  await t.until(() => t.model(RUNS).runs[0]?.status === "completed");
  expect(t.model(RUNS).runs[0].requests).toEqual([]);
}, 60_000);

test("declines a request with a reason", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  await explorer(run, t);
  const view = await startReview(t);
  await t.act(view, "decline", { key: "approved", reason: "Not mine" });
  await t.until(() => t.model(view).run.status === "completed");
  expect(t.model(view).status).toBe("");
}, 60_000);

test("terminates a run", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  await explorer(run, t);
  const view = await startReview(t);
  expect(t.model(view).can.terminate).toBe(true);
  await t.act(view, "terminate", { run: t.model(view).run.run });
  await t.until(() => t.model(view).run.status === "terminated");
  // no longer live: the client half offers no Terminate (RunView: `live`)
  expect(t.model(view).run.live).toBe(false);
  await t.until(() => t.model(RUNS).runs[0]?.status === "terminated");
}, 60_000);

test("cancels a live run (the debugger's)", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  await explorer(run, t);
  const view = await startReview(t);
  await t.act(view, "cancel", { run: t.model(view).run.run });
  await t.until(() => t.model(view).run.status === "cancelled");
  expect(t.model(view).requests).toEqual([]);
}, 60_000);

test("keeps its runs across a reload", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  await explorer(run, t);
  const view = await startReview(t);
  await t.act(view, "cancel", { run: t.model(view).run.run });
  await t.until(() => t.model(view).run.status === "cancelled");
  t.stub.close();
  // a reload: a new connection, the explorer opened again
  const again = await tab();
  await explorer(run, again);
  expect(again.model(RUNS).runs.map((r: Json) => r.status)).toEqual(["cancelled"]);
}, 60_000);

test("resumes the runs left running by a restart, so their requests can be answered", async () => {
  const { h, run, tab } = await processes();
  const t = await tab();
  await explorer(run, t);
  const view = await startReview(t);
  const id = t.model(view).run.run;
  // every object evicted (a restart of the host), then a page load
  h.sleep();
  const again = await tab();
  await explorer(run, again);
  expect(again.model(RUNS).runs[0]).toMatchObject({ run: id, status: "running" });
  await again.act(RUNS, "open", { run: id });
  await again.until(() => again.model(view)?.run?.live);
  expect(again.model(view).can.answer).toBe(true);
  expect(again.model(view).requests).toHaveLength(1);
  await again.act(view, "answer", { key: "approved", value: true });
  await again.until(() => again.model(view).run.status === "completed");
  h.sleep();
}, 60_000);

test("a view opened again comes to the front: a Start form chosen again, a run opened from the runs", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  await explorer(run, t);
  const focused = () => t.model(WORKBENCH_VIEW)?.focus?.id;
  const view = await startReview(t);
  await t.until(() => focused() === view);
  await t.act(LIBRARY, "choose", { process: "review" });
  await t.until(() => focused() === START);
  await t.act(RUNS, "open", { run: t.model(view).run.run });
  await t.until(() => focused() === view);
}, 60_000);

// ---- the debugger's end-to-end tests (statewalker-fsm apps/fsm-process-debugger/test/e2e.test.ts),
// on the debugger's panels as workbench views (statewalker-root#786): each panel a view of its own,
// driven by its actions; what the page shows of a panel is its model here.

/** The debugger of `target` for alice: every panel's view id, and helpers on them. */
function debuggerOf(t: Subscriber, target: { run: string } | { process: string }) {
  const part = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  const key = "run" in target ? `run-${part(target.run)}` : `def-${part(target.process)}`;
  const id = (panel: string) => `fsm-debug-alice-${key}-${panel}`;
  const model = (panel: string) => t.model(id(panel));
  const ctx = () => model("toolbar")?.context ?? {};
  return {
    id,
    model,
    ctx,
    act: (panel: string, action: string, input: object = {}) => t.act(id(panel), action, input),
    path: () => (model("data")?.instance?.path ?? []).join(" / "),
  };
}

/** Opens `process`'s definition in the debugger and starts it, paused or not; the run's
 * debugger, once its panels are open. */
async function startDebugging(
  run: (c: { id: string }, a?: object) => Promise<Json>,
  t: Subscriber,
  process: string,
  paused: boolean,
) {
  await run(OpenDebugger, { process });
  const def = debuggerOf(t, { process });
  await t.until(() => def.ctx().mode === "definition");
  expect(def.model("toolbar").parameters).not.toBeUndefined();
  const before = new Set(t.stub.surfaceIds());
  await def.act("toolbar", "start", paused ? { paused: true } : {});
  const opened = () =>
    t.stub
      .surfaceIds()
      .find(
        (s: string) =>
          s.startsWith("fsm-debug-alice-run-") && s.endsWith("-toolbar") && !before.has(s),
      );
  await t.until(() => opened());
  const runId = t.model(opened() as string).context.run as string;
  const dbg = debuggerOf(t, { run: runId });
  await t.until(() => dbg.ctx().run === runId && dbg.model("data") !== undefined);
  return { ...dbg, run: runId };
}

const finished = (d: ReturnType<typeof debuggerOf>) =>
  d.ctx().live === false && d.ctx().mode === "recorded";

test("opens a definition without a run, its chart and no history; Start paused opens the run paused", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  await run(OpenDebugger, { process: "Steps" });
  const def = debuggerOf(t, { process: "Steps" });
  await t.until(() => def.ctx().mode === "definition");
  expect(Object.values(def.model("chart").charts).map((c: Json) => c.key)).toEqual(["Steps"]);
  expect(def.model("history")?.entries ?? null).toBeNull();
  const d = await startDebugging(run, t, "Steps", true);
  expect(d.ctx()).toMatchObject({ mode: "live", live: true, process: "Steps" });
  expect(d.model("toolbar").control).toMatchObject({ status: "paused" });
  expect(d.model("held").held.map((h: Json) => h.event)).toEqual(["go"]);
  expect(d.path()).toBe("Steps / Main / Prep");
  expect(Object.values(d.model("chart").charts).map((c: Json) => c.key)).toEqual(["Steps"]);
  await t.until(() => d.model("timeline")?.timeline);
}, 60_000);

/** Starts Steps paused, steps once at the live edge, and moves the cursor back to the first step. */
async function behindTheEdge(run: (c: { id: string }, a?: object) => Promise<Json>, t: Subscriber) {
  const d = await startDebugging(run, t, "Steps", true);
  await d.act("toolbar", "step", { kind: "into" });
  await t.until(() => d.path() === "Steps / Main / Inner / A");
  // the history: back to the first step
  await t.until(() => d.model("history")?.entries?.length > 0);
  const first = d.model("history").entries.find((e: Json) => e.type === "step");
  await d.act("history", "seek", { stamp: first.stamp });
  await t.until(() => d.ctx().cursor !== undefined && d.ctx().mode === "recorded");
  await t.until(() => d.path() === "Steps / Main / Prep");
  return d;
}

test("drives Run control at the live edge, and moves the cursor behind it", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  const d = await behindTheEdge(run, t);
  // behind the edge a step moves the cursor only
  await d.act("toolbar", "step", { kind: "into" });
  await t.until(() => d.path() === "Steps / Main / Inner / A");
  expect(d.ctx().cursor).toBeDefined();
  await d.act("toolbar", "back");
  await t.until(() => d.path() === "Steps / Main / Prep");
}, 60_000);

test("goes live again from behind the edge, and runs the run to its end", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  const d = await behindTheEdge(run, t);
  // Continue goes live; Continue again runs the run to its end
  await d.act("toolbar", "continue");
  await t.until(() => d.ctx().mode === "live" && d.ctx().cursor === undefined);
  expect(d.model("toolbar").control).toMatchObject({ status: "paused" });
  await d.act("toolbar", "continue");
  await t.until(() => finished(d));
}, 60_000);

test("stops at a breakpoint, shows watches, and evaluates the console", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  const d = await startDebugging(run, t, "Steps", true);
  await d.act("breakpoints", "set", { breakpoints: [{ kind: "state", state: "B" }] });
  await t.until(() => d.model("breakpoints").breakpoints.length === 1);
  await d.act("watches", "set", { watches: ["state"] });
  await t.until(() => JSON.stringify(d.model("watches").watches).includes('"Prep"'));
  await d.act("toolbar", "continue");
  await t.until(() => d.model("toolbar").control?.stopped?.reason === "breakpoint");
  await t.until(() => JSON.stringify(d.model("watches").watches).includes('"B"'));
  await d.act("console", "query", { expression: "size(path)" });
  await t.until(() => d.model("console").results.length === 1);
  expect(d.model("console").results[0].values).toEqual([{ instance: "root", value: 4 }]);
}, 60_000);

test("answers a run's request from the debugger, and the run goes on", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  const d = await startDebugging(run, t, "Hello", false);
  // the run's requests are answered on its view, which the debugger's run opens
  await run(OpenRun, { run: d.run });
  const view = `fsm-run-alice-${d.run}`;
  await t.until(() => t.model(view)?.requests?.length === 1);
  expect(t.model(view).requests[0].message).toBe("Say hello?");
  await t.act(view, "answer", { key: "ack", value: { loud: true } });
  await t.until(() => finished(d));
}, 60_000);

test("restarts from the cursor: the alternative run opens, live", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  const d = await startDebugging(run, t, "Steps", false);
  await t.until(() => finished(d));
  await d.act("toolbar", "back");
  await t.until(() => d.ctx().cursor !== undefined);
  const before = new Set(t.stub.surfaceIds());
  await d.act("toolbar", "restart");
  const opened = () =>
    t.stub
      .surfaceIds()
      .find(
        (s: string) =>
          s.startsWith("fsm-debug-alice-run-") && s.endsWith("-toolbar") && !before.has(s),
      );
  await t.until(() => opened());
  const alternative = t.model(opened() as string).context;
  expect(alternative.run).not.toBe(d.run);
  expect(alternative.process).toBe("Steps");
}, 60_000);

test("cancels a live run", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  const d = await startDebugging(run, t, "Steps", true);
  await d.act("toolbar", "cancel");
  await t.until(() => finished(d));
  const listed = (await run(ListRuns)).find((r: Json) => r.run === d.run);
  expect(listed.status).toBe("cancelled");
}, 60_000);

test("terminates a live run", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  const d = await startDebugging(run, t, "Steps", true);
  await d.act("toolbar", "terminate");
  await t.until(() => finished(d));
  expect((await run(ListRuns)).find((r: Json) => r.run === d.run).status).toBe("terminated");
  // no longer live: Terminate refused
  await d.act("toolbar", "terminate");
  await t.until(() => /not live/.test(d.model("toolbar").status));
}, 60_000);

test("opens finished runs read-only, after a reload too", async () => {
  const { run, tab } = await processes();
  let t = await tab();
  const d = await startDebugging(run, t, "Steps", false);
  await t.until(() => finished(d));
  t.stub.close();
  t = await tab();
  await run(OpenDebugger, { run: d.run });
  const again = debuggerOf(t, { run: d.run });
  await t.until(() => finished(again));
  // the live acts are refused: Pause, a breakpoint, Force
  await again.act("toolbar", "pause");
  await t.until(() => /not live/.test(again.model("toolbar").status));
  await again.act("breakpoints", "set", { breakpoints: [{ kind: "state", state: "B" }] });
  await t.until(() => /not live/.test(again.model("breakpoints").status));
  await again.act("held", "force", { event: "fin" });
  await t.until(() => /not live/.test(again.model("held").status));
}, 60_000);

test("moves the cursor of a finished run with the commands, after a reload too", async () => {
  const { run, tab } = await processes();
  let t = await tab();
  const d = await startDebugging(run, t, "Steps", false);
  await t.until(() => finished(d));
  t.stub.close();
  t = await tab();
  await run(OpenDebugger, { run: d.run });
  const again = debuggerOf(t, { run: d.run });
  await t.until(() => finished(again));
  await again.act("toolbar", "back");
  await t.until(() => again.ctx().cursor !== undefined);
  expect(finished(again)).toBe(true);
}, 60_000);

test("shows a run's sub-processes in the run tree, and the picked one's data", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  const d = await startDebugging(run, t, "Trio", false);
  await t.until(() => d.model("tree")?.tree?.groups?.[0]?.label === "Item ×3: 3 done");
  await d.act("tree", "expand", { group: d.model("tree").tree.groups[0].key });
  await t.until(() => d.model("tree").expanded.length === 1);
  const members = d.model("tree").tree.groups[0].members;
  expect(members.map((m: Json) => [m.process, m.status])).toEqual([
    ["Item", "completed"],
    ["Item", "completed"],
    ["Item", "completed"],
  ]);
  const child = members[1].instance;
  await d.act("tree", "pick", { instance: child });
  await t.until(() => d.model("data")?.instance?.instance === child);
  expect(d.model("data").instance.process).toBe("Item");
}, 60_000);

test("places each panel in a tab of its own, all following the picked state", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  const d = await startDebugging(run, t, "Trio", false);
  await t.until(() => d.model("tree")?.tree?.groups?.[0]?.count === 3);
  for (const panel of [
    "toolbar",
    "timeline",
    "history",
    "tree",
    "chart",
    "data",
    "watches",
    "breakpoints",
    "held",
    "console",
  ])
    expect(t.stub.surfaceIds()).toContain(d.id(panel));
  const child = JSON.stringify(d.model("tree").tree).match(
    /"instance":"(root\.[^"]+)"/,
  )?.[1] as string;
  await d.act("chart", "pick", { instance: child });
  for (const panel of ["toolbar", "data", "tree", "chart", "watches"])
    await t.until(() => d.model(panel)?.context?.picked?.instance === child);
}, 60_000);

test("the debugger is an owner's: a writer and a reader may not open it", async () => {
  const { h, run } = await processes();
  await run(StartRun, { process: "Steps", params: {} });
  const share = async (user: string, level: string | null) => {
    const alice = await h.login("alice");
    const res = await h.fetch(
      new Request("http://local/api/runtime/share", {
        method: "POST",
        headers: { authorization: `Bearer ${alice}` },
        body: JSON.stringify({ name: "alice/processes", args: [user, level] }),
      }),
    );
    expect(res.status).toBe(200);
  };
  await share("bob", "write");
  await share("carol", "read");
  for (const user of ["bob", "carol"]) {
    const token = await h.login(user);
    const res = await h.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: "alice/processes",
          args: [OpenDebugger.id, { process: "Steps" }],
        }),
      }),
    );
    expect(res.status, user).toBe(403);
  }
}, 60_000);

// ---- the rest of the explorer's end-to-end tests, on statewalker-fsm's apps' processes (#786) ----

/** Starts Expense from its Start form as the apps' tests do (Ada, USD, urgent); its run view. */
async function startExpense(t: Subscriber, employee = "Ada"): Promise<string> {
  const start = "fsm-start-alice-expense";
  await t.act(LIBRARY, "choose", { process: "Expense" });
  await t.until(() => t.model(start)?.process);
  await t.write(start, "/draft/employee", employee);
  await t.write(start, "/draft/currency", "USD");
  await t.write(start, "/draft/urgent", "true");
  const before = new Set(t.stub.surfaceIds());
  await t.act(start, "start");
  const opened = () =>
    t.stub.surfaceIds().find((id: string) => id.startsWith("fsm-run-alice-") && !before.has(id));
  await t.until(() => opened() || t.model(start).status);
  expect(t.model(start).status).toBe("");
  const view = opened() as string;
  await t.until(() => t.model(view)?.run?.status === "running");
  return view;
}

const activeStates = (t: Subscriber, view: string) =>
  t
    .model(view)
    .instances.map((i: Json) => i.path.join("/"))
    .join(" ");

test("answers requests of every kind: questions, files, approval, with a file preview", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  await explorer(run, t);
  const view = await startExpense(t);
  await t.until(() => activeStates(t, view).includes("Describe"));
  // questions: text, number, choice
  await t.act(view, "answer", {
    key: "details",
    value: { title: "Train to Basel", amount: 42.5, category: "travel" },
  });
  await t.until(() => activeStates(t, view).includes("Attach"));
  // files: a type the request does not accept is refused before anything is kept
  const file = (name: string, type: string, text: string) => ({
    key: "receipt",
    name,
    type,
    data: Buffer.from(text).toString("base64"),
  });
  await t.act(view, "upload", file("tool.exe", "application/octet-stream", "MZ"));
  await t.until(() => /is not one of \.txt/.test(t.model(view).status));
  expect(t.model(view).uploads?.["root/receipt"]).toBeUndefined();
  // an accepted one is staged and submitted
  await t.act(view, "upload", file("receipt.txt", "text/plain", "Basel 42.50"));
  await t.until(() => t.model(view).uploads?.["root/receipt"]?.length === 1);
  await t.act(view, "answer", { key: "receipt" });
  await t.until(() => activeStates(t, view).includes("Approve"));
  // the summary the run shows, read into the run's preview
  await t.act(view, "read", { instance: "root", path: "summary.md" });
  await t.until(() => t.model(view).preview?.text);
  expect(t.model(view).preview.text).toContain("# Train to Basel");
  // approval
  await t.act(view, "answer", { key: "ok", value: { decision: "approve" } });
  await t.until(() => t.model(view).run.status === "completed");
  await t.until(() => t.model(RUNS).runs.some((r: Json) => r.status === "completed"));
  // the instance's files download as one archive the engine makes on the fly (#649)
  const id = t.model(view).run.run;
  for (const format of ["zip", "tar.gz"] as const) {
    const saved = await run(DownloadFiles, { run: id, instance: "root", format });
    expect(saved.name).toMatch(new RegExp(`-root\\.${format.replace(".", "\\.")}$`));
    const files = archiveFiles(format, Buffer.from(saved.data, "base64"));
    expect(files["root/inputs/receipt/receipt.txt"]).toBe("Basel 42.50");
    expect(files["root/data/summary.md"]).toContain("Train to Basel");
  }
}, 60_000);

test("downloads an ended run's files once its views are gone (a restart)", async () => {
  const { h, run, tab } = await processes();
  let t = await tab();
  await explorer(run, t);
  const view = await startExpense(t);
  await t.act(view, "answer", { key: "details", value: { title: "Taxi", amount: 12 } });
  await t.until(() => activeStates(t, view).includes("Attach"));
  // no receipt: the request is declined, and the claim goes to approval (its summary written)
  await t.act(view, "decline", { key: "receipt", reason: "None" });
  await t.until(() => activeStates(t, view).includes("Approve"));
  await t.act(view, "answer", { key: "ok", value: { decision: "approve" } });
  await t.until(() => t.model(view).run.status === "completed");
  const id = t.model(view).run.run;
  // every object evicted: the ended run's files read from its store
  t.stub.close();
  h.sleep();
  t = await tab();
  await explorer(run, t);
  await t.act(RUNS, "open", { run: id });
  await t.until(() => t.model(view)?.run?.status === "completed");
  const saved = await run(DownloadFiles, { run: id, instance: "root", format: "zip" });
  expect(archiveFiles("zip", Buffer.from(saved.data, "base64"))["root/data/summary.md"]).toContain(
    "Taxi",
  );
}, 60_000);

test("declines a request with a reason (Expense)", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  await explorer(run, t);
  const view = await startExpense(t, "Bob");
  await t.act(view, "decline", { key: "details", reason: "Not mine" });
  await t.until(() => t.model(view).run.status === "completed");
}, 60_000);

test("a choice of the Start form is given as the process has it", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  await explorer(run, t);
  await t.act(LIBRARY, "choose", { process: "Hello" });
  const start = "fsm-start-alice-hello";
  await t.until(() => t.model(start)?.process);
  const { components } = t.stub.surface(start) as Json;
  const { options } = components.find((c: Json) => c.id === "draft_greeting");
  expect(options.map((o: Json) => o.label)).toEqual(["Hi", "Hello"]);
  await t.write(start, "/draft/greeting", [options[1].value]);
  await t.act(start, "start");
  const view = () => t.stub.surfaceIds().find((id: string) => id.startsWith("fsm-run-alice-"));
  await t.until(() => view() || t.model(start).status);
  expect(t.model(start).status).toBe("");
});

test("shows a run's sub-processes, each with its own request to answer", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  await explorer(run, t);
  await t.act(LIBRARY, "choose", { process: "Pair" });
  const start = "fsm-start-alice-pair";
  await t.until(() => t.model(start)?.process);
  const before = new Set(t.stub.surfaceIds());
  await t.act(start, "start");
  const opened = () =>
    t.stub.surfaceIds().find((id: string) => id.startsWith("fsm-run-alice-") && !before.has(id));
  await t.until(() => opened());
  const view = opened() as string;
  await t.until(() => t.model(view)?.instances?.length === 3);
  const children = t.model(view).instances.filter((i: Json) => i.instance.startsWith("root."));
  expect(children).toHaveLength(2);
  await t.until(() => t.model(view).requests.length === 2);
  expect(t.model(view).requests.map((q: Json) => q.message)).toEqual(["Say hello?", "Say hello?"]);
  const first = t.model(view).requests[0];
  await t.act(view, "answer", { key: first.key, instance: first.instance, value: { loud: true } });
  await t.until(() => t.model(view).requests.length === 1);
  await t.until(
    () => t.model(view).instances.filter((i: Json) => i.status === "completed").length === 1,
  );
}, 60_000);

test("shows a run in the graph view, its active state highlighted", async () => {
  const { run, tab } = await processes();
  const t = await tab();
  await explorer(run, t);
  const view = await startExpense(t);
  // the run's chart, and its token at the active state
  const root = t.model(view).instances.find((i: Json) => i.instance === "root");
  expect(root.path.join("/")).toBe("Expense/Describe");
  expect(t.model(view).charts[root.hash]).toMatchObject({ key: "Expense" });
}, 60_000);

test("downloads an instance's files as they were at a history entry", async () => {
  // statewalker/statewalker-fsm#360: Notes writes notes.md twice, a draft and then the final.
  const { run, tab } = await processes();
  const t = await tab();
  const d = await startDebugging(run, t, "Notes", false);
  await t.until(() => finished(d));
  await t.until(
    () => d.model("history")?.entries?.filter((e: Json) => e.type === "write").length === 2,
  );
  const writes = d.model("history").entries.filter((e: Json) => e.type === "write");
  await run(OpenRun, { run: d.run });
  const view = `fsm-run-alice-${d.run}`;
  await t.until(() => t.model(view)?.run);
  for (const [i, notes] of [
    [0, "draft"],
    [1, "final"],
  ] as const) {
    const { stamp } = writes[i];
    const saved = await run(DownloadFiles, {
      run: d.run,
      instance: "root",
      format: "zip",
      at: stamp,
    });
    expect(saved.name).toMatch(new RegExp(`-root-${stamp}\\.zip$`));
    const files = archiveFiles("zip", Buffer.from(saved.data, "base64"));
    expect(files["root/data/notes.md"]).toBe(`# Notes\n\n${notes}\n`);
  }
}, 60_000);

test("reopens a run left waiting after its engine restarted, and the run goes on", async () => {
  const { h, run, tab } = await processes();
  let t = await tab();
  const d = await startDebugging(run, t, "Hello", false);
  await t.until(() => d.ctx().live === true);
  // the engine restarts: every object evicted, the page loads again
  t.stub.close();
  h.sleep();
  t = await tab();
  await run(OpenDebugger, { run: d.run });
  const again = debuggerOf(t, { run: d.run });
  await t.until(() => again.ctx().live === true);
  await run(OpenRun, { run: d.run });
  const view = `fsm-run-alice-${d.run}`;
  await t.until(() => t.model(view)?.requests?.length === 1);
  await t.act(view, "answer", { key: "ack", value: {} });
  await t.until(() => finished(again));
}, 60_000);

test("groups a run's many sub-processes in the run tree and the timeline", async () => {
  // Crowd: 24 items, more tracks than the timeline shows (20)
  const { run, tab } = await processes();
  const t = await tab();
  const d = await startDebugging(run, t, "Crowd", false);
  await t.until(() => d.model("tree")?.tree?.groups?.[0]?.label === "Item ×24: 24 done");
  const group = d.model("tree").tree.groups[0].key;
  await d.act("tree", "expand", { group });
  await t.until(() => d.model("tree").tree.groups[0].members?.length === 24);
  await d.act("tree", "collapse", { group });
  await t.until(() => d.model("tree").tree.groups[0].members === undefined);
  // the timeline sums the items' tracks up per group
  await t.until(() => d.model("timeline")?.timeline);
  const timeline = d.model("timeline").timeline;
  expect(timeline.groups).toEqual([
    expect.objectContaining({ process: "Item", state: "Spread", instances: 24 }),
  ]);
  expect(timeline.visits.filter((v: Json) => v.instance.startsWith("root."))).toEqual([]);
}, 60_000);
