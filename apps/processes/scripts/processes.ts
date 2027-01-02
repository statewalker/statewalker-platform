// The processes application on every host (statewalker-root#792): statewalker-fsm's explorer
// end-to-end tests on the fragment's engine (statewalker-root#785), through each host's edge and
// view hub (`processesSteps`, scripts/run.ts <host>; step 18 of apps/platform-model's scenario
// until statewalker-platform#338) and, in the browser host, the page driven by clicks
// (`processesPageChecks`). Each check names the test of statewalker-fsm's
// apps/fsm-process-explorer/test/e2e.test.ts it ports (the debugger's "cancels a live run" too);
// tests/processes-app.test.ts holds them in process.

import assert from "node:assert/strict";
import { gunzipSync, inflateRawSync } from "node:zlib";
import type { Port } from "@statewalker/core.host";
import { Subscriber } from "@statewalker/core.host/testing";
import {
  AnswerRequest,
  DownloadFiles,
  ID as FSM,
  ListRuns,
  OpenDebugger,
  OpenRequestView,
  ShowProcesses,
  ShowRuns,
  StartRun,
  TerminateRun,
} from "@statewalker/fragment.fsm-process/api";
import { CancelJob, GetJob, ListJobs } from "@statewalker/system.jobs/api";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import type { Browser, Locator, Page } from "playwright-core";

// biome-ignore lint/suspicious/noExplicitAny: the runtime's answers and the page's window, untyped
type Json = any;

export const PROCESSES_APP = "org.statewalker.app.processes";
const P = "alice/processes";
const LIBRARY = "fsm-processes-alice";
const START = "fsm-start-alice-review";
const RUNS = "fsm-runs-alice";

type Rt = (name: string, method: string, ...args: unknown[]) => Promise<Json>;

/** The explorer's tests on this host, as alice (the runtime's owner); with the edge, a
 * writer and a reader too. `restart` puts every object to sleep, as the host restarts. */
export async function processesSteps({
  rt,
  connect,
  restart,
  edge,
  show,
}: {
  rt: Rt;
  connect: (runtime: string) => Promise<Port>;
  restart: () => Promise<unknown>;
  edge?: {
    fetch: (request: Request) => Promise<Response>;
    login: (user: string) => Promise<string>;
  };
  show: (label: string, value: unknown) => void;
}) {
  await rt(P, "create", { id: P, owner: "alice", application: PROCESSES_APP });
  const run = (command: { id: string }, args: object = {}) => rt(P, "run", command.id, args);
  const open = async () => {
    const t = new Subscriber("processes", await connect(P));
    await run(ShowWorkbench);
    await run(ShowProcesses);
    await run(ShowRuns);
    await t.until(() => t.model(LIBRARY)?.processes && t.model(RUNS)?.runs);
    return t;
  };
  const start = async (t: Subscriber, title: string) => {
    await t.act(LIBRARY, "choose", { process: "review" });
    await t.until(() => t.model(START)?.process);
    await t.write(START, "/draft/title", title);
    const before = new Set(t.stub.surfaceIds());
    assert.deepEqual(await t.act(START, "start"), { ok: true });
    const opened = () =>
      t.stub.surfaceIds().find((id: string) => id.startsWith("fsm-run-alice-") && !before.has(id));
    await t.until(() => opened());
    const view = opened() as string;
    await t.until(() => t.model(view)?.run?.status === "running");
    return view;
  };
  /** The view of a run's request, alice's (#788), and her notifications. */
  const askedOf = (run: string) => `fsm-request-alice-${run}-root-approved`;
  const notes = (t: Subscriber): Json[] => t.model(dialogsView("alice"))?.notifications ?? [];
  const toldOf = (t: Subscriber, run: string) =>
    notes(t).some(
      (n) => n.actions?.[0]?.command === OpenRequestView.id && n.actions[0].args?.run === run,
    );

  // "lists the library and starts a process from a form generated from its parameter schema"
  let t = await open();
  show(
    "library",
    t.model(LIBRARY).processes.map((p: Json) => p.name),
  );
  assert.deepEqual(
    t.model(LIBRARY).processes.map((p: Json) => p.name),
    [
      "Batch",
      "Crowd",
      "Expense",
      "Hello",
      "Item",
      "Notes",
      "Pair",
      "Steps",
      "Trio",
      "doze",
      "greet",
      "nap",
      "remind",
      "review",
    ],
  );
  await t.act(LIBRARY, "choose", { process: "review" });
  await t.until(() => t.model(START)?.process);
  await t.act(START, "start");
  await t.until(() => /title/.test(t.model(START).status));
  show("an empty required parameter is refused", t.model(START).status);
  const first = await start(t, "Q4 report");
  await t.until(() => t.model(RUNS).runs.length === 1);
  show(
    "runs",
    t.model(RUNS).runs.map((r: Json) => [r.process, r.status, r.requests.length]),
  );
  assert.equal(t.model(RUNS).runs[0].requests[0].message, "Approve this?");

  // its request opens as alice's view, announced to her (statewalker/statewalker-root#788)
  const firstAsked = askedOf(t.model(first).run.run);
  await t.until(() => t.model(firstAsked)?.request?.key === "approved");
  await t.until(() => toldOf(t, t.model(first).run.run));
  show("its request: a view of its own, announced", t.model(firstAsked).request.message);

  // "answers requests of every kind: questions, files, approval, …" (the review's: an approval),
  // in the request's own view: the run moves on, the view closes
  assert.deepEqual(await t.act(firstAsked, "answer", { value: true }), { ok: true });
  await t.until(() => t.model(first).run.status === "completed");
  await t.until(() => !t.stub.surfaceIds().includes(firstAsked));
  show("approved in the request's view", t.model(first).run.status);

  // "declines a request with a reason"
  const second = await start(t, "Q1");
  await t.act(second, "decline", { key: "approved", reason: "Not mine" });
  await t.until(() => t.model(second).run.status === "completed");
  show("declined with a reason", t.model(second).run.status);

  // "terminates a run"
  const third = await start(t, "Q2");
  await t.act(third, "terminate", { run: t.model(third).run.run });
  await t.until(() => t.model(third).run.status === "terminated");
  show("terminated", t.model(third).run.status);

  // "cancels a live run" (the debugger's), then "keeps its runs across a reload"
  const fourth = await start(t, "Q3");
  await t.act(fourth, "cancel", { run: t.model(fourth).run.run });
  await t.until(() => t.model(fourth).run.status === "cancelled");
  t.stub.close();
  t = await open();
  const statuses = t.model(RUNS).runs.map((r: Json) => r.status);
  show("after a reload (a new connection)", statuses);
  assert.deepEqual(statuses, ["cancelled", "terminated", "completed", "completed"]);

  // the runs are alice's jobs in the Jobs views (statewalker/statewalker-root#885), each with the
  // status its run's view shows
  const jobs = ((await run(ListJobs)).jobs as Json[]).filter((j) => j.fragment === FSM);
  show(
    "the runs as jobs",
    jobs.map((j) => [j.title, j.status]),
  );
  assert.deepEqual(jobs.map((j) => j.status).sort(), [
    "cancelled",
    "cancelled",
    "complete",
    "complete",
  ]);
  assert.ok(jobs.every((j) => j.starter === "alice" && j.id === `${FSM}:${j.title.split(" ")[1]}`));

  // "resumes the runs left running by a restart, so their requests can be answered"
  const left = (await run(StartRun, { process: "review", params: { title: "Q5" } })).run;
  t.stub.close();
  await restart();
  t = await open();
  assert.equal(t.model(RUNS).runs.find((r: Json) => r.run === left)?.status, "running");
  // a page connecting again, after the runtime slept, gets its open request's view back (#788)
  await t.until(() => t.model(askedOf(left))?.request?.key === "approved");
  show("its open request's view, back after a restart", askedOf(left));
  await t.act(RUNS, "open", { run: left });
  const view = `fsm-run-alice-${left}`;
  await t.until(() => t.model(view)?.requests?.length === 1);
  await t.act(view, "answer", { key: "approved", value: false });
  await t.until(() => t.model(view).run.status === "completed");
  await t.until(() => !t.stub.surfaceIds().includes(askedOf(left)));
  show("a run left running by a restart, answered", t.model(view).run.status);
  t.stub.close();

  // a run that sleeps wakes with its app runtime (statewalker-root#785): its timer is the fragment
  // instance's alarm; every object sleeps meanwhile, and the run has ended when the runtime is
  // reached again (the alarm woke the instance, or, on a host whose restart drops alarms, the
  // instance's next call resumed the run and its overdue timer fired)
  const napping = (await run(StartRun, { process: "nap", params: {} })).run;
  await restart();
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  const napped = async () =>
    ((await run(ListRuns)) as Json[]).find((r: Json) => r.run === napping)?.status;
  for (let i = 0; i < 100 && (await napped()) !== "completed"; i++)
    await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(await napped(), "completed");
  show("a run that slept through a restart, woken", await napped());

  // a request a timer opens, while nobody acts on the runtime: its view opens and alice is told
  // (#788; the instance's alarm tells the runtime, statewalker-platform#454)
  t = await open();
  const reminding = (await run(StartRun, { process: "remind", params: {} })).run;
  await t.until(() => t.model(askedOf(reminding))?.request?.key === "approved", 15_000);
  await t.until(() => toldOf(t, reminding));
  await t.act(askedOf(reminding), "answer", { value: true });
  await t.until(() => !t.stub.surfaceIds().includes(askedOf(reminding)));
  show("a request a timer opened: its view, announced, answered", askedOf(reminding));

  // the rest of the explorer's tests, on statewalker-fsm's apps' processes (#786)
  // "answers requests of every kind: questions, files, approval, with a file preview"
  const EXPENSE = "fsm-start-alice-expense";
  await t.act(LIBRARY, "choose", { process: "Expense" });
  await t.until(() => t.model(EXPENSE)?.process);
  await t.write(EXPENSE, "/draft/employee", "Ada");
  await t.write(EXPENSE, "/draft/currency", "USD");
  let before = new Set(t.stub.surfaceIds());
  await t.act(EXPENSE, "start");
  const newRun = () =>
    t.stub.surfaceIds().find((id: string) => id.startsWith("fsm-run-alice-") && !before.has(id));
  await t.until(() => newRun());
  const expense = newRun() as string;
  const states = () =>
    t
      .model(expense)
      .instances.map((i: Json) => i.path.join("/"))
      .join(" ");
  await t.until(() => states().includes("Describe"));
  await t.act(expense, "answer", {
    key: "details",
    value: { title: "Train to Basel", amount: 42.5 },
  });
  await t.until(() => states().includes("Attach"));
  await t.act(expense, "upload", {
    key: "receipt",
    name: "tool.exe",
    type: "application/octet-stream",
    data: Buffer.from("MZ").toString("base64"),
  });
  await t.until(() => /is not one of/.test(t.model(expense).status));
  await t.act(expense, "upload", {
    key: "receipt",
    name: "receipt.txt",
    type: "text/plain",
    data: Buffer.from("Basel 42.50").toString("base64"),
  });
  await t.until(() => t.model(expense).uploads?.["root/receipt"]?.length === 1);
  await t.act(expense, "answer", { key: "receipt" });
  await t.until(() => states().includes("Approve"));
  await t.act(expense, "read", { instance: "root", path: "summary.md" });
  await t.until(() => t.model(expense).preview?.text);
  assert.match(t.model(expense).preview.text, /# Train to Basel/);
  await t.act(expense, "answer", { key: "ok", value: { decision: "approve" } });
  await t.until(() => t.model(expense).run.status === "completed");
  // the instance's files as one archive the engine makes on the fly (#649)
  for (const format of ["zip", "tar.gz"] as const) {
    const saved = await run(DownloadFiles, {
      run: t.model(expense).run.run,
      instance: "root",
      format,
    });
    const files = archiveFiles(format, Buffer.from(saved.data, "base64"));
    assert.equal(files["root/inputs/receipt/receipt.txt"], "Basel 42.50");
    assert.match(files["root/data/summary.md"] ?? "", /Train to Basel/);
  }
  show("Expense: questions, a file refused then one uploaded, the summary, approved", "completed");

  // "shows a run's sub-processes, each with its own request to answer"
  const PAIR = "fsm-start-alice-pair";
  await t.act(LIBRARY, "choose", { process: "Pair" });
  await t.until(() => t.model(PAIR)?.process);
  before = new Set(t.stub.surfaceIds());
  await t.act(PAIR, "start");
  await t.until(() => newRun());
  const pair = newRun() as string;
  await t.until(() => t.model(pair)?.requests?.length === 2);
  const asked = t.model(pair).requests[0];
  await t.act(pair, "answer", { key: asked.key, instance: asked.instance, value: { loud: true } });
  await t.until(() => t.model(pair).requests.length === 1);
  show(
    "Pair: its two sub-processes, one answered",
    t.model(pair).instances.map((i: Json) => [i.instance, i.status]),
  );

  // the debugger's tests (statewalker-fsm apps/fsm-process-debugger/test/e2e.test.ts), on its
  // panels as workbench views: "opens a definition …; Start paused opens the run paused", "drives
  // Run control at the live edge …", "stops at a breakpoint, shows watches, and evaluates the
  // console", "goes live again … and runs the run to its end"
  await run(OpenDebugger, { process: "Steps" });
  const def = (panel: string) => t.model(`fsm-debug-alice-def-steps-${panel}`);
  await t.until(() => def("toolbar")?.context?.mode === "definition");
  before = new Set(t.stub.surfaceIds());
  await t.act("fsm-debug-alice-def-steps-toolbar", "start", { paused: true });
  const toolbarOf = () =>
    t.stub
      .surfaceIds()
      .find(
        (id: string) =>
          id.startsWith("fsm-debug-alice-run-") && id.endsWith("-toolbar") && !before.has(id),
      );
  await t.until(() => toolbarOf());
  const prefix = (toolbarOf() as string).slice(0, -"toolbar".length);
  const panel = (name: string) => t.model(`${prefix}${name}`);
  const act = (name: string, action: string, input: object = {}) =>
    t.act(`${prefix}${name}`, action, input);
  const path = () => (panel("data")?.instance?.path ?? []).join(" / ");
  await t.until(() => panel("toolbar")?.control?.status === "paused" && path());
  assert.equal(path(), "Steps / Main / Prep");
  assert.deepEqual(
    panel("held").held.map((h: Json) => h.event),
    ["go"],
  );
  await act("toolbar", "step", { kind: "into" });
  await t.until(() => path() === "Steps / Main / Inner / A");
  await act("breakpoints", "set", { breakpoints: [{ kind: "state", state: "B" }] });
  await act("watches", "set", { watches: ["state"] });
  await act("toolbar", "continue");
  await t.until(() => panel("toolbar")?.control?.stopped?.reason === "breakpoint");
  await t.until(() => JSON.stringify(panel("watches").watches).includes('"B"'));
  await act("console", "query", { expression: "size(path)" });
  await t.until(() => panel("console")?.results?.length === 1);
  assert.deepEqual(panel("console").results[0].values, [{ instance: "root", value: 4 }]);
  await act("breakpoints", "set", { breakpoints: [] });
  await act("toolbar", "continue");
  await t.until(() => panel("toolbar")?.context?.live === false);
  show(
    "the debugger: Steps started paused, stepped, stopped at B, run to its end",
    panel("toolbar").context.mode,
  );
  t.stub.close();

  // fsm.process's examples (#792): the examples application runs the fragment's `examples` set,
  // its modules loaded with the Worker on this host too; Triage runs to its end, its agent's
  // question answered (the agent state plays its scripted stand-in), as "Triage (agents) runs to
  // its end, answered in the Requests panel" does
  const X = "alice/examples";
  await rt(X, "create", {
    id: X,
    owner: "alice",
    application: "org.statewalker.app.process-examples",
  });
  const triage = (await rt(X, "run", StartRun.id, { process: "Triage", params: {} })).run;
  const triageAsks = async (key: string) => {
    for (let i = 0; i < 100; i++) {
      const listed = ((await rt(X, "run", ListRuns.id, {})) as Json[]).find(
        (r) => r.run === triage,
      );
      const q = listed?.requests?.find((r: Json) => r.key === key);
      if (q) return q;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`Triage: no request ${key}`);
  };
  await triageAsks("issue");
  await rt(X, "run", AnswerRequest.id, {
    run: triage,
    key: "issue",
    value: { summary: "Invoices show the wrong total", customer: "ACME" },
  });
  await triageAsks("agent-ask-1");
  await rt(X, "run", AnswerRequest.id, {
    run: triage,
    key: "agent-ask-1",
    value: { component: "billing" },
  });
  let triaged = "";
  for (let i = 0; i < 100 && triaged !== "completed"; i++) {
    triaged = ((await rt(X, "run", ListRuns.id, {})) as Json[]).find(
      (r) => r.run === triage,
    )?.status;
    if (triaged !== "completed") await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(triaged, "completed");
  show("the examples application: Triage, its agent's question answered", triaged);

  if (edge) {
    // a writer starts and may not terminate; a reader sees and may not start (ADR point 5)
    const post = async (user: string, method: string, ...args: unknown[]) => {
      const res = await edge.fetch(
        new Request(`http://local/api/runtime/${method}`, {
          method: "POST",
          headers: { authorization: `Bearer ${await edge.login(user)}` },
          body: JSON.stringify({ name: P, args }),
        }),
      );
      return { status: res.status, ...((await res.json()) as Json) };
    };
    assert.equal((await post("alice", "share", "bob", "write")).status, 200);
    assert.equal((await post("alice", "share", "carol", "read")).status, 200);
    const bobs = await post("bob", "run", StartRun.id, {
      process: "review",
      params: { title: "B" },
    });
    assert.equal(bobs.value?.status, "running", JSON.stringify(bobs));
    const refused = await post("bob", "run", TerminateRun.id, { run: bobs.value.run });
    assert.notEqual(refused.status, 200);
    const carols = await post("carol", "run", StartRun.id, { process: "review", params: {} });
    assert.equal(carols.status, 403);
    show("a writer may not terminate, a reader may not start", [refused.status, carols.status]);
    // bob's run asks him: not carol's request to open; alice, an admin, opens it (#788)
    const ref = { run: bobs.value.run, key: "approved", instance: "root" };
    assert.notEqual((await post("carol", "run", OpenRequestView.id, ref)).status, 200);
    const opened = await post("alice", "run", OpenRequestView.id, ref);
    assert.equal(opened.status, 200, JSON.stringify(opened));
    assert.equal(opened.value.surfaceId, `fsm-request-alice-${bobs.value.run}-root-approved`);
    show("bob's request: not carol's to open, alice's (an admin)", opened.value.surfaceId);
    // bob's run is his job: not carol's to see; bob cancels it from the Jobs views, through the
    // engine (statewalker/statewalker-root#885)
    const job = `${FSM}:${bobs.value.run}`;
    const listed = await post("bob", "run", ListJobs.id, {});
    assert.ok(
      listed.value.jobs.some((j: Json) => j.id === job && j.status === "running"),
      JSON.stringify(listed),
    );
    assert.equal((await post("carol", "run", GetJob.id, { job })).status, 404);
    const cancelled = await post("bob", "run", CancelJob.id, { job });
    assert.equal(cancelled.value?.status, "cancelled", JSON.stringify(cancelled));
    const after = ((await post("bob", "run", ListRuns.id, {})).value as Json[]).find(
      (r) => r.run === bobs.value.run,
    );
    assert.equal(after?.status, "cancelled");
    show("a writer's run cancelled from his Jobs list", [cancelled.value.status, after.status]);
    await post("alice", "share", "bob", null);
    await post("alice", "share", "carol", null);
  }
}

/** The processes application's page on the browser host, driven by clicks (the
 * explorer's tests as a person runs them). `origin` serves the page; the tab runs CellB. */
export async function processesPageChecks(browser: Browser, origin: string, shots: string) {
  console.log("\nThe processes application in the page, driven by clicks (#792)");
  const page = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const RT = "dave/processes";
  const load = async () => {
    await page.goto(`${origin}/?host=browser&runtime=${RT}&app=${PROCESSES_APP}`);
    await page.evaluate(() => (window as Json).pm.booted);
  };
  try {
    await load();
    const panel = (id: string) => page.locator(`[data-panel="${id}"]`);
    const library = panel("fsm-processes-dave");
    const runs = panel("fsm-runs-dave");
    const start = panel("fsm-start-dave-review");
    /** The view of the `n`th run of this runtime (r0001, …). */
    const run = (n: number) => panel(`fsm-run-dave-r${String(n).padStart(4, "0")}`);
    /** Brings a DockView tab to the front, by its title. */
    const front = (title: string) =>
      page
        .locator(".dv-tab")
        .filter({ hasText: new RegExp(`^${title}$`) })
        .click();
    /** Starts a review, the `n`th run; its request's view opens in front of the run's
     * (#788), so the run's is brought to the front once both are there. */
    const startReview = async (title: string, n: number) => {
      await library.getByRole("button", { name: "Start review" }).click();
      await start.getByLabel("Title (required)").fill(title);
      await start.getByRole("button", { name: "Start", exact: true }).click();
      const id = `r${String(n).padStart(4, "0")}`;
      await page
        .locator(".dv-tab")
        .filter({ hasText: `review ${id}: approved` })
        .waitFor();
      await front(`review ${id}`);
    };

    // the header names the application the runtime runs, with its accent (statewalker-platform#333)
    await page.locator("header strong", { hasText: "Processes" }).waitFor();
    await page.locator('header [data-brand-accent="#b45309"]').waitFor();
    if ((await page.title()) !== "Processes")
      throw new Error(`the tab's title: ${await page.title()}`);
    console.log("   the header and the tab's title name the processes application");

    // "lists the library and starts a process from a form generated from its parameter schema"
    await library.getByText("Asks for an approval", { exact: true }).waitFor();
    await library.getByRole("button", { name: "Start review" }).click();
    await start.getByRole("button", { name: "Start", exact: true }).click();
    await start.getByText("review: title is required").waitFor();
    // typing into the form's bound field, each key written to the view object and echoed back,
    // keeps the same input focused and draws none of the form anew (statewalker/webrun-views#25)
    const title = start.getByLabel("Title (required)");
    await title.click();
    await start.evaluate((root) => {
      for (const el of [root, ...root.querySelectorAll("*")]) (el as Json).__kept = true;
    });
    await page.keyboard.type("Draft", { delay: 80 });
    await page.waitForFunction(
      () => (document.activeElement as HTMLInputElement | null)?.value === "Draft",
    );
    await page.waitForTimeout(500);
    const typed = await start.evaluate((root) => ({
      focused: (document.activeElement as Json)?.__kept === true,
      redrawn: [root, ...root.querySelectorAll("input, button, label")].filter(
        (el) => !(el as Json).__kept,
      ).length,
    }));
    assert.deepEqual(typed, { focused: true, redrawn: 0 }, "typing into the Start form");
    console.log("   typing into the Start form keeps its input focused, the form is kept");
    await startReview("Q4 report", 1);
    await run(1).getByTestId("run-status").getByText("running").waitFor();
    await front("Runs");
    const row = (n: number) => runs.locator(`tr[data-run="r${String(n).padStart(4, "0")}"]`);
    await row(1).getByText("Approve this?").waitFor();
    console.log(
      "   an empty title refused; started from the Start form; the runs list shows its request",
    );

    // its request opens as a view of its own, listed in the bell while it waits, and is answered
    // there (statewalker/statewalker-root#788); "answers requests of every kind: …" (an approval)
    const asked = panel("fsm-request-dave-r0001-root-approved");
    const bell = page.locator("header").getByRole("button", { name: /^Notifications/ });
    const notice = page.getByText("review r0001 asks: Approve this?");
    await bell.click();
    await notice.waitFor();
    // its own button, the entry after it (the run's end is told in the bell too)
    const opens = page
      .locator("[data-notice]")
      .filter({ has: notice })
      .locator("xpath=following-sibling::*[1][normalize-space(.)='Open']");
    await opens.waitFor();
    await page.keyboard.press("Escape");
    await front("review r0001: approved");
    await asked.getByText("Approve this?").waitFor();
    await page.screenshot({ path: `${shots}processes-request.png` });
    await asked.getByRole("button", { name: "Approve" }).click();
    await asked.waitFor({ state: "detached" });
    // answered: the bell says so, and keeps nothing that is over
    await bell.click();
    await page
      .locator("[data-notice]")
      .filter({ hasText: "You approved: Approve this?" })
      .waitFor();
    await notice.waitFor({ state: "detached" });
    await page.keyboard.press("Escape");
    await front("review r0001");
    await run(1).getByTestId("run-status").getByText("completed").waitFor();
    await front("Runs");
    await row(1).getByText("completed").waitFor();
    console.log(
      `   its request announced, opened as a view, approved there; the run and the runs list say completed (${shots}processes-request.png)`,
    );

    // "declines a request with a reason"
    await startReview("Q1", 2);
    // the run's own view lists the request, and opens it where it is answered
    const requests = run(2).getByRole("region", { name: "Requests" });
    await requests.getByRole("button", { name: "Open the request" }).click();
    const second = panel("fsm-request-dave-r0002-root-approved");
    await second.getByLabel("Reason").fill("Not mine");
    await second.getByRole("button", { name: "Decline" }).click();
    await second.waitFor({ state: "detached" });
    await front("review r0002");
    await run(2).getByTestId("run-status").getByText("completed").waitFor();
    console.log("   declined with a reason");

    // "terminates a run": Terminate asks first, then the run ends and the button goes
    await startReview("Q2", 3);
    await run(3).getByTestId("run-status").getByText("running").waitFor();
    await run(3).getByRole("region", { name: "Requests" }).waitFor();
    await page.screenshot({ path: `${shots}processes.png` });
    await run(3).getByRole("button", { name: "Terminate the run" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Terminate the run" }).click();
    await run(3).getByTestId("run-status").getByText("terminated").waitFor();
    assert.equal(await run(3).getByRole("button", { name: "Terminate the run" }).count(), 0);
    console.log(`   terminated after the AlertDialog (a run waiting: ${shots}processes.png)`);

    // "keeps its runs across a reload"
    await load();
    await front("Runs");
    await row(3).getByText("terminated").waitFor();
    assert.equal(await runs.locator("tr[data-run]").count(), 3);
    console.log("   the runs kept across a reload");

    // "answers requests of every kind: questions, files, approval, with a file preview" (#786)
    await library.getByRole("button", { name: "Start Expense" }).click();
    const expenseStart = panel("fsm-start-dave-expense");
    await expenseStart.getByLabel("Employee (required)").fill("Ada");
    await expenseStart.getByRole("button", { name: "Start", exact: true }).click();
    const expense = run(4);
    // each request in its own view, opened as it is asked and closed once answered
    const requestsOf = () => page.locator('[data-panel^="fsm-request-dave-r0004-"]');
    await requestsOf().getByLabel("Title").fill("Train to Basel");
    await requestsOf().getByLabel("Amount").fill("42.5");
    await requestsOf().getByRole("radio", { name: "travel" }).check();
    await requestsOf().getByRole("button", { name: "Submit" }).click();
    await requestsOf().getByText("Attach the receipt").waitFor();
    await requestsOf()
      .getByLabel(/^Upload/)
      .setInputFiles({ name: "receipt.txt", mimeType: "text/plain", buffer: Buffer.from("Basel") });
    await requestsOf().getByRole("status").getByText("receipt.txt: done").waitFor();
    await requestsOf().getByRole("button", { name: "Submit" }).click();
    // the run's files stay in its own view, a click away
    await requestsOf().getByRole("button", { name: "Open the run" }).click();
    await expense.getByRole("button", { name: "Open", exact: true }).click();
    await page.getByRole("dialog").getByText("# Train to Basel").waitFor();
    await page.keyboard.press("Escape");
    await requestsOf().getByRole("button", { name: "Approve" }).click();
    await requestsOf().waitFor({ state: "detached" });
    await expense.getByTestId("run-status").getByText("completed").waitFor();
    const downloaded = page.waitForEvent("download");
    await expense
      .getByTestId("instance-download")
      .first()
      .getByRole("button", { name: "Download files (zip)" })
      .click();
    const saved = await downloaded;
    assert.match(saved.suggestedFilename(), /-root\.zip$/);
    const zip = await saved.createReadStream().then(async (stream) => {
      const chunks: Buffer[] = [];
      for await (const c of stream) chunks.push(c as Buffer);
      return Buffer.concat(chunks);
    });
    assert.match(archiveFiles("zip", zip)["root/data/summary.md"] ?? "", /Train to Basel/);
    console.log(
      "   Expense by clicks: its questions, a receipt uploaded, the summary previewed, approved, its files downloaded as a zip",
    );

    // the debugger's panels, from View › Debugger: Steps started paused, a step into (#786)
    await page
      .getByRole("menubar", { name: "Menu bar" })
      .getByRole("menuitem", { name: "View" })
      .click();
    await page.getByRole("menuitem", { name: "Debugger" }).click();
    await panel("fsm-targets-dave")
      .getByRole("button", { name: "Debug Steps (definition)" })
      .click();
    const control = page.getByRole("region", { name: "Run control", exact: true }).first();
    await control.getByText("no run yet").waitFor();
    await control.getByRole("button", { name: "Start paused" }).click();
    const live = page
      .getByRole("region", { name: "Run control", exact: true })
      .filter({ hasText: "live, paused" });
    await live.waitFor();
    await live.getByRole("button", { name: "Step into" }).click();
    // the ten panels in an arrangement (#356): four groups of the main area, none holding more
    // than three of the run's panels (the definition's debugger beside them, in the same
    // groups), the run's control and its data in view together
    const groups = await page.evaluate(() =>
      [...document.querySelectorAll(".dv-groupview")]
        .map(
          (g) =>
            [...g.querySelectorAll(".dv-tab")].filter((t) =>
              / · Steps \S/.test(t.textContent ?? ""),
            ).length,
        )
        .filter((n) => n > 0),
    );
    assert.equal(groups.length, 4, `the debugger's groups: ${groups}`);
    assert.ok(Math.max(...groups) <= 3, `a group of more than three panels: ${groups}`);
    await page
      .getByRole("region", { name: /^(Data|Watches)$/ })
      .first()
      .waitFor();
    assert.ok(await live.isVisible(), "the run control is hidden behind the data");
    console.log(
      `   the debugger's panels in four groups (${groups.join(", ")}), control and data in view`,
    );
    // each panel is a tab of its own: the Data panel's to the front
    await page
      .locator(".dv-tab")
      .filter({ hasText: /^Data · Steps / })
      .first()
      .click();
    await page
      .getByRole("region", { name: "Data", exact: true })
      .filter({ hasText: "Steps / Main / Inner / A" })
      .first()
      .waitFor();
    await page.screenshot({ path: `${shots}processes-debugger.png` });
    console.log(
      `   the debugger by clicks: Start paused, Step into (${shots}processes-debugger.png)`,
    );
    // typing into a panel and submitting keeps the panel and its input, focused, for the next
    // entry: nothing of the panel is drawn anew (statewalker/webrun-views#25)
    await page
      .locator(".dv-tab")
      .filter({ hasText: /^Watches · Steps / })
      .first()
      .click();
    const watches = page.getByRole("region", { name: "Watches", exact: true }).first();
    const expression = watches.getByRole("textbox", { name: "Expression", exact: true });
    await expression.click();
    await watches.evaluate((root) => {
      for (const el of [root, ...root.querySelectorAll("*")]) (el as Json).__kept = true;
    });
    const focusedKept = () =>
      page.evaluate(() => {
        const a = document.activeElement as Json;
        return a?.tagName === "INPUT" && a.__kept === true;
      });
    await page.keyboard.type("1 + 1", { delay: 50 });
    assert.ok(await focusedKept(), "typing moved the focus off the Expression input");
    await page.keyboard.press("Enter");
    await watches.getByText("1 + 1").waitFor();
    assert.equal(await expression.inputValue(), "");
    assert.ok(await focusedKept(), "Enter moved the focus off the Expression input");
    await page.keyboard.type("2 + 2", { delay: 50 });
    await watches.getByRole("button", { name: "Add" }).click();
    await watches.getByText("2 + 2").waitFor();
    assert.ok(await focusedKept(), "Add moved the focus off the Expression input");
    const redrawn = await watches.evaluate(
      (root) =>
        [root, ...root.querySelectorAll("input, button, label")].filter(
          (el) => !(el as Json).__kept,
        ).length,
    );
    assert.equal(redrawn, 0, "the Watches panel's controls were drawn anew");
    await page.screenshot({ path: `${shots}processes-debugger-watches.png` });
    console.log(
      `   a watch added by Enter and by Add: the Expression input keeps the focus, the panel is kept (${shots}processes-debugger-watches.png)`,
    );
    // the debugger's "cancels a live run" on the page Worker (statewalker-fsm#391,
    // statewalker-platform#551): the paused run, cancelled from Run control, ends at once
    const runTab = page
      .locator(".dv-tab")
      .filter({ hasText: /^Run control · Steps \S+$/ })
      .first();
    await runTab.click();
    const runId = ((await runTab.textContent()) ?? "").replace(/^Run control · Steps /, "");
    const runControl = page
      .getByRole("region", { name: "Run control", exact: true })
      .filter({ hasText: runId });
    await runControl.getByRole("button", { name: "Cancel", exact: true }).click();
    // it asks first
    const sure = page.getByRole("alertdialog").getByRole("button", { name: "Cancel Run" });
    await sure.waitFor();
    const cancelled = Date.now();
    await sure.click();
    await waitOrExplain(
      runControl.filter({ hasText: "finished: read-only" }),
      2_400,
      async () => ({
        runControl: await runControl.textContent(),
        engine: await page
          .evaluate(([rt, id]) => (window as Json).pm.call("runtime", rt, "run", id, {}), [
            RT,
            ListRuns.id,
          ] as const)
          .then((runs: Json[]) => runs.find((r) => r.run === runId)),
      }),
      `${shots}processes-debugger-cancel.png`,
      page,
    );
    console.log(
      `   the debugger by clicks: a paused run cancelled (${runId}), read-only in ${Date.now() - cancelled} ms`,
    );

    assert.deepEqual(errors, []);
  } finally {
    await page.context().close();
  }
}

/** A request that comes while the person writes opens behind what they write in, which keeps the keys
 * and every letter (statewalker-platform#1033); its notice tells of it. */
export async function requestWhileWriting(browser: Browser, origin: string) {
  for (const [where, width] of [
    ["on a wide page", 1280],
    ["on a phone", 390],
  ] as const) {
    const page = await (await browser.newContext({ viewport: { width, height: 800 } })).newPage();
    const RT = `dave/writes-${width}`;
    try {
      await page.goto(`${origin}/?host=browser&runtime=${RT}&app=${PROCESSES_APP}`);
      await page.evaluate(() => (window as Json).pm.booted);
      const run = (id: string, args: object) =>
        page.evaluate(
          ([rt, id, args]) => (window as Json).pm.call("runtime", rt, "run", id, args),
          [RT, id, args] as const,
        );
      if (width < 600) await page.getByRole("button", { name: "More" }).click();
      await page.getByRole("button", { name: "Start review" }).click();
      const title = page.getByLabel("Title (required)");
      await title.click();
      const words = "every letter stays where it is typed";
      const typing = page.keyboard.type(words, { delay: 100 });
      await run(StartRun.id, { process: "review", params: { title: "While they write" } });
      await page
        .getByRole("button", { name: /Notifications/ })
        .getByText("1")
        .waitFor();
      await typing;
      await page.waitForTimeout(300);
      assert.equal(await title.inputValue(), words, where);
      assert.ok(await title.isVisible(), where);
      if (width < 600) {
        // answered, its view goes with the panel it opened in, and what was written is in front
        await page.getByRole("button", { name: /Notifications/ }).click();
        await page.getByRole("menuitem", { name: "Open", exact: true }).click();
        const panel = page.locator("[data-drawer]");
        await panel.getByRole("button", { name: "Approve", exact: true }).click();
        await panel.waitFor({ state: "detached" });
        assert.ok(await title.isVisible(), where);
      }
      console.log(
        `   a request while the person writes takes neither the front nor a key, ${where}`,
      );
    } finally {
      await page.context().close();
    }
  }
}

/** Waits up to `ms` for `locator`; on a timeout, saves a screenshot to `shot` and fails with what
 * `explain` reads (the run's engine status, the region's text): the evidence of a flaky wait
 * (statewalker-platform#551). */
async function waitOrExplain(
  locator: Locator,
  ms: number,
  explain: () => Promise<unknown>,
  shot: string,
  page: Page,
) {
  try {
    await locator.waitFor({ timeout: ms });
  } catch (e) {
    await page.screenshot({ path: shot }).catch(() => {});
    const evidence = await explain().catch((err) => `unreadable: ${err}`);
    throw new Error(
      `${e instanceof Error ? e.message.split("\n")[0] : e}\n  evidence: ${JSON.stringify(evidence)}\n  screenshot: ${shot}`,
    );
  }
}

/** The files of a zip or tar.gz archive, by path, as text (statewalker-fsm's apps'
 * test/archives.ts): what the tests read of a download. */
export function archiveFiles(format: "zip" | "tar.gz", bytes: Uint8Array): Record<string, string> {
  const files: Record<string, string> = {};
  const text = (b: Uint8Array) => new TextDecoder().decode(b);
  if (format === "tar.gz") {
    const tar = gunzipSync(bytes);
    for (let at = 0; at + 512 <= tar.length; ) {
      const header = tar.subarray(at, at + 512);
      if (header.every((b) => b === 0)) break;
      const name = text(header.subarray(0, 100)).replace(/\0.*$/s, "");
      const size = Number.parseInt(
        text(header.subarray(124, 136)).replace(/\0.*$/s, "").trim() || "0",
        8,
      );
      if (String.fromCharCode(header[156] || 0x30) === "0")
        files[name] = text(tar.subarray(at + 512, at + 512 + size));
      at += 512 + Math.ceil(size / 512) * 512;
    }
    return files;
  }
  // zip: its central directory gives each entry's sizes (a streamed entry has none locally)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end > 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = text(bytes.subarray(at + 46, at + 46 + nameLength));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    if (!name.endsWith("/")) files[name] = text(method === 8 ? inflateRawSync(data) : data);
    at += 46 + nameLength + extra + comment;
  }
  return files;
}
