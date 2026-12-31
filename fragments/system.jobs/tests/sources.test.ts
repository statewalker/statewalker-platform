// A fragment's own jobs in the Jobs commands and views (statewalker/statewalker-root#885;
// core.sdk's `JobSource`), on the test application (app.ts) with the source stand-in
// (source-stand-in.ts): its tasks listed beside the Workflows' jobs, newest first, each named by
// its fragment; read and cancelled by their starter and admins only (404 for the others), an
// agent's task marked with it and cancelled by it alone (403 for another); a member's Jobs list
// going stale as a task changes, and its starter notified when it ends.

import { Subscriber } from "@statewalker/core.host/testing";
import { dialogsView, SetSetting, ShowWorkbench } from "@statewalker/system.workbench/api";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  CancelJob,
  GetJob,
  type JobDetail,
  type JobInfo,
  jobsView,
  ListJobs,
  OpenJob,
  ShowJobs,
} from "../src/api.js";
import { TOLD } from "../src/start.js";
import { squatterTestApp, start } from "./app.js";
import { AddTask, FinishTask, refusals, SOURCE, TryProvide, WaitTask } from "./source-stand-in.js";
import { StartWork } from "./stand-in.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
type Json = any;

let app: Awaited<ReturnType<typeof start>> | undefined;
// however short the jobs are
beforeEach(() => {
  TOLD.after = 0;
});
afterEach(async () => {
  await app?.h.close();
  app = undefined;
});

async function sourcesApp(application = undefined as typeof squatterTestApp | undefined) {
  app = await start(application);
  const { ok } = app;
  const list = async (token: string) => (await ok<{ jobs: JobInfo[] }>(token, ListJobs)).jobs;
  const add = async (token: string, title: string) =>
    (await ok<{ job: string }>(token, AddTask, { title })).job;
  const get = (token: string, job: string, since?: number) =>
    ok<JobDetail>(token, GetJob, since === undefined ? { job } : { job, since });
  return { ...app, list, add, get };
}

test("a fragment's own jobs are listed beside the Workflows', seen by their starter and admins", async () => {
  const { alice, bob, carol, ok, run, list, add, get } = await sourcesApp();
  const work = (await ok<{ job: string }>(bob, StartWork, { title: "Bob's export", steps: 1 })).job;
  const task = await add(bob, "Bob's task");
  expect(task).toBe(`${SOURCE}:t1`);

  const bobs = await list(bob);
  // newest first: the task, then the Workflow's job
  expect(bobs.map((j) => j.id)).toEqual([task, work]);
  expect(bobs[0]).toMatchObject({
    id: task,
    fragment: SOURCE,
    workflow: "task",
    title: "Bob's task",
    starter: "bob",
    status: "running",
  });
  expect(bobs[0]?.agent).toBeUndefined();
  expect((await list(alice)).map((j) => j.id)).toContain(task);
  expect((await list(carol)).map((j) => j.id)).not.toContain(task);

  expect(await get(bob, task)).toMatchObject({
    id: task,
    log: [{ stamp: 1, text: "started by bob" }],
    stamp: 1,
  });
  await ok(bob, FinishTask, { task: "t1" });
  // a reader catches up from the stamp it read
  expect((await get(bob, task, 1)).log.map((l) => l.text)).toEqual(["done"]);
  expect((await get(alice, task)).status).toBe("complete");
  // not carol's: missing for her
  expect((await run(carol, GetJob, { job: task })).status).toBe(404);
  expect((await run(carol, CancelJob, { job: task })).status).toBe(404);
  // an ended job stays as it ended
  expect(await ok<JobInfo>(bob, CancelJob, { job: task })).toMatchObject({ status: "complete" });
}, 60_000);

test("a fragment's job is cancelled by its starter or an admin; an agent cancels only its own", async () => {
  const { alice, bob, agent, other, ok, run, list, add, get } = await sourcesApp();
  const bobs = await add(bob, "Bob's");
  const admin = await add(bob, "Bob's, for alice to stop");
  const its = await add(agent, "The assistant's");
  const alices = await add(alice, "Alice's own");

  expect((await list(agent)).find((j) => j.id === its)).toMatchObject({
    starter: "alice",
    agent: "assistant",
  });
  // an agent sees its user's jobs, not bob's
  expect((await run(agent, GetJob, { job: bobs })).status).toBe(404);
  // not its user's own job, not another agent's
  expect((await run(agent, CancelJob, { job: alices })).status).toBe(403);
  expect((await run(other, CancelJob, { job: its })).status).toBe(403);
  expect(await ok<JobInfo>(agent, CancelJob, { job: its })).toMatchObject({
    id: its,
    status: "cancelled",
  });

  expect(await ok<JobInfo>(bob, CancelJob, { job: bobs })).toMatchObject({ status: "cancelled" });
  expect(await ok<JobInfo>(alice, CancelJob, { job: admin })).toMatchObject({
    status: "cancelled",
  });
  expect((await get(bob, admin)).log.map((l) => l.text)).toEqual(["started by bob", "cancelled"]);
}, 60_000);

test("a member's Jobs list goes stale as their task changes; its starter is told when it ends", async () => {
  const { alice, bob, ok, connect, add } = await sourcesApp();
  const b = new Subscriber("bob", await connect(bob));
  const a = new Subscriber("alice", await connect(alice));
  await ok(alice, ShowWorkbench);
  const notes = (tab: Subscriber, user: string) =>
    ((tab.model(dialogsView(user)) as Json)?.notifications ?? []) as Json[];

  const { surfaceId } = await ok<{ surfaceId: string }>(bob, ShowJobs);
  expect(surfaceId).toBe(jobsView("bob"));
  await b.until(() => Array.isArray(b.model(surfaceId)?.jobs));
  // as its panel does: a stale list reads again
  const changed = async (act: () => Promise<unknown>) => {
    const stale = b.model(surfaceId).stale ?? 0;
    const out = await act();
    await b.until(() => (b.model(surfaceId).stale ?? 0) > stale);
    expect(await b.act(surfaceId, "refresh")).toEqual({ ok: true });
    return out;
  };
  const task = (await changed(() => add(bob, "Bob's task"))) as string;
  await b.until(() => b.model(surfaceId).jobs.some((j: Json) => j.id === task));

  await changed(() => ok(bob, FinishTask, { task: "t1" }));
  await b.until(
    () => b.model(surfaceId).jobs.find((j: Json) => j.id === task)?.status === "complete",
  );

  await b.until(() => notes(b, "bob").length === 1);
  expect(notes(b, "bob")[0]).toMatchObject({
    level: "success",
    actions: [{ command: OpenJob.id, args: { job: task } }],
  });
  expect(notes(b, "bob")[0].message).toContain("Bob's task");
  expect(notes(a, "alice")).toEqual([]);
}, 60_000);

test("a fragment provides its own jobs only, and only from its start", async () => {
  const { alice, bob, ok, list, add } = await sourcesApp(squatterTestApp);
  const task = await add(bob, "Bob's task");
  // the squatter's start claimed the source stand-in's jobs: refused, and none of its jobs listed
  expect(refusals.some((r) => /may provide its own jobs only/.test(r))).toBe(true);
  expect((await list(alice)).filter((j) => j.fragment === SOURCE).map((j) => j.id)).toEqual([task]);
  // the one it provided under its own id while it started, read once: listed under its own id
  // (carol's), never under the source stand-in's
  expect(
    (await list(alice)).filter((j) => j.title === "Not mine").map((j) => [j.id, j.fragment]),
  ).toEqual([["test.jobs-squatter:t1", "test.jobs-squatter"]]);
  // outside a start, even its own: refused
  expect((await ok<{ error: string }>(alice, TryProvide)).error).toMatch(
    /from a fragment's start only/,
  );
}, 60_000);

// A fragment's own job may change (start waiting on a person) and keep its `updated`, as an FSM
// run does: its open view still goes stale (statewalker/statewalker-platform#524, gate pass 1).
test("a job's view goes stale when a fragment's own job starts waiting, its `updated` kept", async () => {
  const { bob, ok, connect, add } = await sourcesApp();
  const b = new Subscriber("bob", await connect(bob));
  const task = await add(bob, "Bob's task");
  const { surfaceId } = await ok<{ surfaceId: string }>(bob, OpenJob, { job: task });
  await b.until(() => b.model(surfaceId)?.labels && b.model(surfaceId).job?.id === task);
  const stale = b.model(surfaceId).stale ?? 0;
  await ok(bob, WaitTask, { task: "t1" });
  await b.until(() => (b.model(surfaceId).stale ?? 0) > stale);
  expect(await b.act(surfaceId, "refresh")).toEqual({ ok: true });
  await b.until(() => b.model(surfaceId).job.waitsOn === "request");
}, 60_000);

// The starter's notification is in the interface language when the job ends, not the one of the
// first notification (statewalker/statewalker-platform#524, gate pass 1).
test("a job's end is told in the language set since the last one", async () => {
  const { alice, bob, ok, connect, add } = await sourcesApp();
  const b = new Subscriber("bob", await connect(bob));
  await ok(alice, ShowWorkbench);
  const notes = () => ((b.model(dialogsView("bob")) as Json)?.notifications ?? []) as Json[];
  await add(bob, "One");
  await ok(bob, FinishTask, { task: "t1" });
  await b.until(() => notes().length === 1);
  expect(notes()[0].message).toContain("One");
  expect(notes()[0].message).not.toContain("La tâche");
  await ok(alice, SetSetting, { key: "system.l10n/locale", value: "fr" });
  await add(bob, "Two");
  await ok(bob, FinishTask, { task: "t2" });
  await b.until(() => notes().length === 2);
  expect(notes()[1].message).toBe("La tâche « Two » est terminée");
  expect(notes()[1].actions[0].label).toBe("Ouvrir");
}, 60_000);
