// A request that names a person is theirs (statewalker-platform#952): Bob, named in Alice's poll or
// as her claim's approver, gets the question in his bell and as his view; whoever else reads the
// run sees that it waits for him; an owner may answer in his place, and the run says so. A run
// that ended keeps its story: each question, its answer, who and when, and the outcome.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import jobs from "@statewalker/system.jobs";
import { GetJob } from "@statewalker/system.jobs/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import {
  AnswerRequest,
  CancelRun,
  ID,
  ListRuns,
  OpenRequestView,
  OpenRun,
  StartRun,
  viewPrefixes,
} from "../src/api.js";

const fsmProcess = await fragmentPackage(new URL("..", import.meta.url));

// biome-ignore lint/suspicious/noExplicitAny: answers and views are any JSON
type Json = any;

async function team() {
  const app = await testApplication([l10n, workbench, jobs, fsmProcess], {
    owner: "alice",
    settings: { [`${ID}/library`]: "examples" },
  });
  await app.call("share", "bob", "write");
  await app.call("share", "carol", "write");
  await app.call("share", "dan", "read");
  const runAs = app.runAs as (
    user: string,
    command: { id: string },
    args?: object,
  ) => Promise<Json>;
  await runAs("alice", ShowWorkbench);
  const tab = async (user: string) => new Subscriber(user, await app.connect(user));
  /** The run's view for `user`, once `ready` holds. */
  const runView = async (t: Subscriber, user: string, run: string, ready: (m: Json) => boolean) => {
    const { surfaceId } = await runAs(user, OpenRun, { run });
    await t.until(() => t.model(surfaceId)?.run && ready(t.model(surfaceId)));
    return { surfaceId, model: t.model(surfaceId) as Json };
  };
  const requestIn = async (t: Subscriber, run: string) => {
    let id: string | undefined;
    await t.until(() => {
      id = t.surfaces().find((s) => s.startsWith(viewPrefixes.request) && s.includes(run));
      return id && (t.model(id) as Json)?.request;
    });
    return id as string;
  };
  return { app, runAs, tab, runView, requestIn };
}

test("a poll asks each voter, the others see whom it waits for, and the count is found later", async () => {
  const { runAs, tab, runView, requestIn } = await team();
  const bob = await tab("bob");
  const alice = await tab("alice");
  const { run } = await runAs("alice", StartRun, { process: "TeamPoll" });
  // the voters are chosen from the members who can answer
  const setup = await requestIn(alice, run);
  expect((alice.model(setup) as Json).people).toEqual(["alice", "bob", "carol"]);
  await expect(
    runAs("alice", AnswerRequest, {
      run,
      key: "setup",
      value: { question: "Extra insulation?", voters: "alice, dan" },
    }),
  ).rejects.toThrow(/dan is not a member who can answer here. Choose among alice, bob, carol/);
  await alice.act(setup, "answer", {
    value: { question: "Extra insulation?", voters: "alice, bob" },
  });

  const bobs = await requestIn(bob, run);
  expect((bob.model(bobs) as Json).request).toMatchObject({
    message: "Extra insulation?",
    to: "bob",
  });
  expect((bob.model(bobs) as Json).can).toEqual({ answer: true });
  await bob.until(
    () => ((bob.model(dialogsView("bob")) as Json)?.notifications ?? []).length === 1,
  );
  // carol, who is asked nothing, sees whom it waits for and not what they are asked
  const carols = ((await runAs("carol", ListRuns)) as Json[]).find((r) => r.run === run);
  expect(carols.requests).toEqual([]);
  expect(carols.waiting.map((w: Json) => w.to).sort()).toEqual(["alice", "bob"]);
  await expect(
    runAs("carol", OpenRequestView, { run, key: "ballot", instance: "root.2" }),
  ).rejects.toThrow(/No request/);

  await bob.act(bobs, "answer", { value: { choice: "yes" } });
  const alices = await requestIn(alice, run);
  await alice.act(alices, "answer", { value: { choice: "yes" } });
  const { model } = await runView(alice, "alice", run, (m) => m.history?.status === "completed");
  expect(model.history).toMatchObject({
    status: "completed",
    outcome: "More yes than no.",
    results: { tally: { yes: 2, no: 0, abstain: 0 } },
  });
  expect(model.history.asked.map((q: Json) => [q.message, q.to, q.answer.by])).toEqual([
    ["What do you ask, and whom?", undefined, "alice"],
    ["Extra insulation?", "alice", "alice"],
    ["Extra insulation?", "bob", "bob"],
  ]);
}, 60_000);

test("a claim's approver is asked, and an owner who answers in their place is named", async () => {
  const { runAs, tab, runView, requestIn } = await team();
  const claim = async (user: string) => {
    const { run } = await runAs(user, StartRun, { process: "Expense" });
    await runAs(user, AnswerRequest, {
      run,
      key: "details",
      value: { title: "Insulation", amount: 850, approver: "bob" },
    });
    return run as string;
  };
  // carol's claim is not carol's to approve
  const carols = await claim("carol");
  await expect(
    runAs("carol", AnswerRequest, { run: carols, key: "ok", value: true }),
  ).rejects.toThrow(/No request ok/);
  const carol = await tab("carol");
  const { model: waits } = await runView(carol, "carol", carols, (m) => m.waiting.length === 1);
  expect(waits.waiting).toEqual([{ instance: "root", key: "ok", to: "bob" }]);
  expect(waits.requests).toEqual([]);
  expect(waits.history.asked.map((q: Json) => q.key)).toEqual(["details"]);
  const bob = await tab("bob");
  await bob.act(await requestIn(bob, carols), "answer", { value: true });
  const { model } = await runView(carol, "carol", carols, (m) => m.history?.status === "completed");
  expect(model.history).toMatchObject({
    outcome: "Approved.",
    by: "bob",
    results: { expense: { title: "Insulation", amount: 850 } },
  });

  // an owner answers in bob's place, and both names are kept
  const second = await claim("carol");
  await runAs("alice", AnswerRequest, { run: second, key: "ok", value: false });
  const { model: after } = await runView(carol, "carol", second, (m) => !!m.history?.status);
  expect(after.history.asked.at(-1)).toMatchObject({
    to: "bob",
    answer: { by: "bob", inPlaceBy: "alice", value: { decision: "reject" } },
  });
}, 60_000);

test("who started a run is told who answered it in fact, and no one name for what several were asked", async () => {
  const { runAs, tab, requestIn } = await team();
  const carol = await tab("carol");
  const outcome = async (run: string) =>
    (await runAs("carol", GetJob, { job: `${ID}:${run}` })).outcome;
  const { run: claim } = await runAs("carol", StartRun, { process: "Expense" });
  await runAs("carol", AnswerRequest, {
    run: claim,
    key: "details",
    value: { title: "Insulation", amount: 850, approver: "bob" },
  });
  await runAs("alice", AnswerRequest, { run: claim, key: "ok", value: false });
  expect(await outcome(claim)).toBe('Approve "Insulation", 850? Rejected. (alice)');

  const { run: poll } = await runAs("carol", StartRun, { process: "TeamPoll" });
  const setup = await requestIn(carol, poll);
  await carol.act(setup, "answer", {
    value: { question: "Extra insulation?", voters: "alice, bob" },
  });
  for (const user of ["alice", "bob"]) {
    const t = await tab(user);
    await t.act(await requestIn(t, poll), "answer", { value: { choice: "yes" } });
  }
  await expect.poll(() => outcome(poll)).toBe("More yes than no.");
}, 60_000);

test("whoever is asked reads what they answered, and that a request went when its run was cancelled", async () => {
  const { runAs, tab, requestIn } = await team();
  const bob = await tab("bob");
  const told = () =>
    (((bob.model(dialogsView("bob")) as Json)?.notifications ?? []) as Json[]).map(
      (n) => n.message,
    );
  const claim = async (title: string) => {
    const { run } = await runAs("alice", StartRun, { process: "Expense" });
    await runAs("alice", AnswerRequest, {
      run,
      key: "details",
      value: { title, amount: 80, approver: "bob" },
    });
    return run as string;
  };
  const gutters = await claim("Gutters");
  await bob.act(await requestIn(bob, gutters), "answer", { value: false });
  await bob.until(() => told().includes('You rejected: Approve "Gutters", 80?'));

  const paint = await claim("Paint");
  await bob.until(() => told().some((m) => m.includes("asks:")));
  await runAs("alice", CancelRun, { run: paint });
  const gone = `Expense ${paint} was cancelled, and no longer asks you: Approve "Paint", 80?`;
  await bob.until(() => told().includes(gone));
  expect(told().filter((m) => m.includes("Paint"))).toEqual([gone]);
}, 60_000);
