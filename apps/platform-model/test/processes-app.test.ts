// The processes application (statewalker-root#792, #645 Q2, #762 step 6): statewalker-fsm's
// explorer and debugger apps as one application on the platform, over the fragment
// org.statewalker.fsm-process. Its end-to-end tests, ported from the apps' suites, are below
// (each named after the test it ports); they run on every host in scripts/scenario.ts too.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { localHost } from "@statewalker/core.host.node";
import {
  ID as FSM,
  ListRuns,
  ShowProcesses,
  ShowRuns,
  StartRun,
} from "@statewalker/fragment.fsm-process/api";
import { WORKBENCH_VIEW } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";
import { processesApp } from "../apps/processes.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

test("the processes application is the workbench and the FSM process fragment, translated", () => {
  expect(processesApp.id).toBe("org.statewalker.app.processes");
  expect(processesApp.fragments).toEqual(["system.l10n", "system.workbench", FSM]);
  expect(catalog.applications.get(processesApp.id)).toBe(processesApp);
  for (const id of processesApp.fragments) expect(catalog.fragments.has(id), id).toBe(true);
  expect(catalog.fragments.has(`${FSM}.l10n`)).toBe(true);
});

// ---- the real engine in the fragment's instance (statewalker-root#785) -------------------------

test("a run that sleeps wakes with its app runtime: the instance's alarm, after an eviction", async () => {
  const { h, run } = await processes();
  const napping = await run(StartRun, { process: "nap", params: {} });
  expect(napping).toMatchObject({ process: "nap", status: "running", live: true });
  // its timer is the fragment instance's alarm, kept by the host
  const instance = `fragment:alice/processes/${FSM}`;
  const due = h.alarms()[instance] as number;
  expect(due).toBeGreaterThan(Date.now());
  // every object evicted while it sleeps: the alarm wakes the instance, whose engine fires the timer
  h.sleep();
  await new Promise((resolve) => setTimeout(resolve, due - Date.now() + 500));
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
  expect(t.model(START).labels.title).toBe("title (required)");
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
