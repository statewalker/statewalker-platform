// The FSM process fragment on its own test application (statewalker-platform#338): the fragment
// and what it requires (system.l10n's L10n; the runtime's Views), with system.workbench for its
// library setting. Tested through its commands, signed in through the edge: the explorer's views
// per member, runs started, answered, declined, cancelled and terminated by the caller's level,
// kept across a sleep, and the commands agents may call. The processes application's own tests
// (apps/processes) drive the same through its catalog, the debugger and the examples.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import {
  AnswerRequest,
  CancelRun,
  DeclineRequest,
  DownloadFiles,
  ListProcesses,
  ListRuns,
  OpenRun,
  ShowProcesses,
  ShowRuns,
  StartRun,
  TerminateRun,
} from "../src/api.js";

// its runtime half and its server part, paired from its package's entries (`.`, `./server`)
const fsmProcess = await fragmentPackage(new URL("..", import.meta.url));

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

async function processesRuntime() {
  const app = await testApplication([l10n, workbench, fsmProcess], { owner: "alice" });
  return {
    app,
    run: app.run as (command: { id: string }, args?: object) => Promise<Json>,
    runAs: app.runAs as (user: string, command: { id: string }, args?: object) => Promise<Json>,
  };
}

test("the library, a run started by command and its views, cancelled, kept across a sleep", async () => {
  const { app, run } = await processesRuntime();
  const names = ((await run(ListProcesses)) as Json[]).map((p) => p.name);
  expect(names).toEqual(expect.arrayContaining(["review", "greet", "Hello"]));
  // a required parameter missing: refused, with the reason, as the declared code `refused`
  await expect(run(StartRun, { process: "review" })).rejects.toThrow(/title is required/);
  await expect(run(StartRun, { process: "review" })).rejects.toMatchObject({
    code: "refused",
    data: { reason: expect.stringMatching(/title is required/) },
  });
  // an input the contract refuses never reaches the engine
  await expect(run(StartRun, {})).rejects.toMatchObject({ code: "invalid-input" });

  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId: library } = await run(ShowProcesses);
  expect(library).toBe("fsm-processes-alice");
  await tab.until(() => tab.model(library)?.processes?.length);
  expect(tab.model(library).processes.map((p: Json) => p.name)).toEqual(names);

  const review = await run(StartRun, { process: "review", params: { title: "Q4 report" } });
  expect(review).toMatchObject({ process: "review", owner: { id: "alice" }, status: "running" });
  const greeted = await run(StartRun, { process: "greet", params: { name: "Ada" } });
  expect(greeted).toMatchObject({ process: "greet", status: "completed" });

  const { surfaceId: runs } = await run(ShowRuns);
  expect(runs).toBe("fsm-runs-alice");
  await tab.until(() => tab.model(runs)?.runs?.length === 2);
  expect(tab.model(runs).runs.map((r: Json) => r.process)).toEqual(["greet", "review"]);
  const { surfaceId: runView } = await run(OpenRun, { run: review.run });
  expect(runView).toBe(`fsm-run-alice-${review.run}`);
  await tab.until(() => tab.model(runView)?.requests?.length === 1);
  expect(tab.model(runView).requests[0]).toMatchObject({ state: "Approve", key: "approved" });

  expect(await run(CancelRun, { run: review.run })).toMatchObject({ status: "cancelled" });
  await tab.until(() => tab.model(runView).run.status === "cancelled");
  // the run view's requests follow on its reload
  await tab.until(() => tab.model(runView).requests.length === 0);

  app.sleep();
  expect(((await run(ListRuns)) as Json[]).map((r) => [r.process, r.status])).toEqual([
    ["greet", "completed"],
    ["review", "cancelled"],
  ]);
}, 60_000);

test("a request answered, another declined with a reason", async () => {
  const { run } = await processesRuntime();
  const approved = await run(StartRun, { process: "review", params: { title: "A" } });
  expect(
    await run(AnswerRequest, { run: approved.run, key: "approved", value: true }),
  ).toMatchObject({ status: "completed" });
  const declined = await run(StartRun, { process: "review", params: { title: "B" } });
  // an answer that does not fit what is asked is refused, and says why; a field it has not, too
  await expect(
    run(AnswerRequest, {
      run: declined.run,
      key: "approved",
      value: { decision: "approve", note: "fine" },
    }),
  ).rejects.toMatchObject({ code: "refused", message: expect.stringMatching(/does not fit/) });
  await expect(
    run(AnswerRequest, { run: declined.run, key: "approved", value: { decision: "perhaps" } }),
  ).rejects.toMatchObject({
    code: "refused",
    message: expect.stringMatching(/does not fit.*decision/),
  });
  // a decline needs its reason: an empty one is refused and the run waits on
  await expect(
    run(DeclineRequest, { run: declined.run, key: "approved", reason: "" }),
  ).rejects.toThrow(/reason/i);
  const waiting = ((await run(ListRuns)) as Json[]).find((r) => r.run === declined.run);
  expect(waiting.status).toBe("running");
  expect(waiting.requests).toHaveLength(1);
  // what its answer must be, for an agent that has no form to read
  expect(waiting.requests[0]).toMatchObject({
    key: "approved",
    schema: { type: "object", additionalProperties: false },
  });
  const after = await run(DeclineRequest, {
    run: declined.run,
    key: "approved",
    reason: "not this quarter",
  });
  expect(after).toMatchObject({ run: declined.run, status: "completed" });
  const listed = ((await run(ListRuns)) as Json[]).find((r) => r.run === declined.run);
  expect(listed.requests).toEqual([]);
}, 60_000);

test("the engine's coded refusals keep their reason, as declared errors (gate pass 1 of #525)", async () => {
  const { run } = await processesRuntime();
  const { run: uri } = await run(StartRun, { process: "review", params: { title: "Q4" } });
  // a file transfer's refusal (FileTransferError, its own `code`): not `internal`
  const refused = await run(DownloadFiles, { run: uri, instance: "nope", format: "zip" }).catch(
    (e) => e,
  );
  expect(["not-found", "refused"]).toContain(refused.code);
  expect(refused.data.reason).toMatch(/nope/);
  await expect(run(AnswerRequest, { run: uri, key: "zzz", value: true })).rejects.toMatchObject({
    code: "not-found",
  });
}, 60_000);

test("members by level: a reader sees, a writer starts and cancels only its own, the owner terminates", async () => {
  const { app, run, runAs } = await processesRuntime();
  await app.call("share", "bob", "write");
  await app.call("share", "carol", "read");
  const mine = await run(StartRun, { process: "review", params: { title: "Q4" } });
  const bobs = await runAs("bob", StartRun, { process: "review", params: { title: "Q4" } });
  expect(bobs).toMatchObject({ owner: { id: "bob" }, status: "running" });

  // carol reads the runs, starts nothing
  expect(((await runAs("carol", ListRuns)) as Json[]).length).toBe(2);
  await expect(
    runAs("carol", StartRun, { process: "review", params: { title: "x" } }),
  ).rejects.toThrow(/may not/);
  // bob cancels his own run, not alice's, and terminates none
  await expect(runAs("bob", CancelRun, { run: mine.run })).rejects.toThrow(/may not/);
  await expect(runAs("bob", TerminateRun, { run: bobs.run })).rejects.toThrow(/may not/);
  expect(await runAs("bob", CancelRun, { run: bobs.run })).toMatchObject({ status: "cancelled" });
  // the owner terminates
  expect(await run(TerminateRun, { run: mine.run })).toMatchObject({ status: "terminated" });
  // each member's view is their own
  expect((await runAs("bob", ShowRuns)).surfaceId).toBe("fsm-runs-bob");
}, 60_000);

test("agents may list, start, answer, decline, cancel and terminate; the views are people's", async () => {
  // exposed to the assistant and to an outside agent over MCP, for whom the same policy asks
  for (const c of [ListProcesses, ListRuns, StartRun, AnswerRequest, DeclineRequest, CancelRun])
    expect(c.expose, c.id).toEqual(["agent", "mcp"]);
  expect(TerminateRun.expose).toEqual(["agent", "mcp"]);
  for (const c of [ShowProcesses, ShowRuns, OpenRun]) expect(c.expose ?? [], c.id).toEqual([]);
  const { app } = await processesRuntime();
  const tools = (await app.call("tools")) as { name: string }[];
  expect(tools.map((t) => t.name.split("__")[1]).sort()).toEqual([
    "answer",
    "cancel",
    "decline",
    "download-files",
    "processes",
    "runs",
    "start",
    "terminate",
  ]);
  // terminate is the owner's (admin) whoever calls it
  expect(TerminateRun.access).toBe("admin");
}, 60_000);
