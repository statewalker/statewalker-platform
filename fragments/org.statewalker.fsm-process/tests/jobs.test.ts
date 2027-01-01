// The fragment's runs in the Jobs views (statewalker/statewalker-root#885; ADR jobs-as-workflows,
// decision 6), on its jobs test application (tests/jobs/app.ts) through the Jobs commands
// (system.jobs): a run a member starts is their job, its status and log as the fragment's own
// views show them (the run's view, the debugger's history), read by its starter and admins only;
// cancelled there through the engine's cancel, by its starter or an admin, an agent's by that
// agent alone; a member's Jobs list going stale as their run moves on, and its starter told when
// it ends.

import { Subscriber } from "@statewalker/core.host/testing";
import {
  CancelJob,
  GetJob,
  type JobDetail,
  type JobInfo,
  jobsView,
  ListJobs,
  OpenJob,
  ShowJobs,
} from "@statewalker/system.jobs/api";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { afterEach, expect, test, vi } from "vitest";
import { AnswerRequest, ID, ListRuns, OpenDebugger, OpenRun, StartRun } from "../src/api.js";
import { start } from "./jobs/app.js";

// biome-ignore lint/suspicious/noExplicitAny: answers and views are any JSON
type Json = any;

let app: Awaited<ReturnType<typeof start>> | undefined;
afterEach(async () => {
  await app?.h.close();
  app = undefined;
});

async function jobsApp() {
  app = await start();
  const { ok } = app;
  const list = async (token: string) => (await ok<{ jobs: JobInfo[] }>(token, ListJobs)).jobs;
  const get = (token: string, job: string, since?: number) =>
    ok<JobDetail>(token, GetJob, since === undefined ? { job } : { job, since });
  const review = async (token: string, title = "Q4 report") =>
    (await ok<Json>(token, StartRun, { process: "review", params: { title } })).run as string;
  return { ...app, list, get, review, job: (run: string) => `${ID}:${run}` };
}

test("a member's run is their job: its status and log as the fragment's views show them", async () => {
  const { alice, bob, carol, ok, run, connect, list, get, review, job } = await jobsApp();
  const r = await review(bob);
  const listed = (await list(bob)).find((j) => j.id === job(r));
  expect(listed).toMatchObject({
    id: job(r),
    fragment: ID,
    workflow: "review",
    title: `review ${r}`,
    starter: "bob",
    status: "running",
  });
  expect(listed?.agent).toBeUndefined();
  expect(listed?.created).toBeGreaterThan(0);
  // an admin sees it; another member does not
  expect((await list(alice)).map((j) => j.id)).toContain(job(r));
  expect((await list(carol)).map((j) => j.id)).not.toContain(job(r));
  expect((await run(carol, GetJob, { job: job(r) })).status).toBe(404);

  // its status is the run's, as the fragment's run view shows it
  const tab = new Subscriber("alice", await connect(alice));
  const { surfaceId: runView } = await ok<Json>(alice, OpenRun, { run: r });
  await tab.until(() => tab.model(runView)?.run?.status === "running");
  const waiting = await get(bob, job(r));
  expect(waiting.status).toBe("running");
  expect(waiting.log.length).toBeGreaterThan(0);
  expect(waiting.log.map((l) => l.stamp)).toEqual(waiting.log.map((_, i) => i + 1));
  expect(waiting.stamp).toBe(waiting.log.length);
  expect(waiting.log[0]?.text).toMatch(/^start root/);

  await ok(bob, AnswerRequest, { run: r, key: "approved", value: true });
  await tab.until(() => tab.model(runView)?.run?.status === "completed");
  const done = await get(bob, job(r));
  expect(done).toMatchObject({ status: "complete" });
  expect(done.ended).toBeGreaterThan(0);
  // the lines after the stamp read: only those, numbered on
  const after = await get(bob, job(r), waiting.stamp);
  expect(after.log.map((l) => l.stamp)[0]).toBe(waiting.stamp + 1);
  expect([...waiting.log, ...after.log]).toEqual(done.log);

  // its log is the run's history, as the debugger's History panel lists it
  const { surfaceId: toolbar } = await ok<Json>(alice, OpenDebugger, { run: r });
  const history = toolbar.replace(/-toolbar$/, "-history");
  await tab.until(() => (tab.model(history)?.entries?.length ?? 0) > 0);
  const entries = tab.model(history).entries as Json[];
  expect(done.log.map((l) => l.text)).toEqual(
    entries.map((e) => `${e.type} ${e.instance} ${e.event ?? e.state ?? ""}`.trim()),
  );
  // the FSM's own list agrees
  const runs = (await ok<Json[]>(bob, ListRuns)).find((x) => x.run === r);
  expect(runs.status).toBe("completed");
}, 60_000);

test("a run with an open request waits on a person, in the list, the job and the Jobs view", async () => {
  const { alice, bob, ok, connect, list, get, review, job } = await jobsApp();
  const b = new Subscriber("bob", await connect(bob));
  const { surfaceId } = await ok<{ surfaceId: string }>(bob, ShowJobs);
  await b.until(() => Array.isArray(b.model(surfaceId)?.jobs));
  const r = await review(bob);
  // the review asks its owner "approved?": an open request, addressed to bob
  expect((await list(bob)).find((j) => j.id === job(r))).toMatchObject({
    status: "running",
    waitsOn: "request",
  });
  expect((await list(alice)).find((j) => j.id === job(r))?.waitsOn).toBe("request");
  expect(await get(bob, job(r))).toMatchObject({ waitsOn: "request" });
  // the Jobs view, read again as its panel does once stale, shows it
  await b.until(async () => {
    await b.act(surfaceId, "refresh");
    return b.model(surfaceId).jobs.find((j: Json) => j.id === job(r))?.waitsOn === "request";
  });

  // answered: the run moves on and waits on nobody
  const stale = b.model(surfaceId).stale ?? 0;
  await ok(bob, AnswerRequest, { run: r, key: "approved", value: true });
  await b.until(() => (b.model(surfaceId).stale ?? 0) > stale);
  const done = await get(bob, job(r));
  expect(done.status).toBe("complete");
  expect(done.waitsOn).toBeUndefined();
  expect((await list(bob)).find((j) => j.id === job(r))?.waitsOn).toBeUndefined();
}, 60_000);

test("a run is cancelled from the Jobs views through the engine, by its starter or an admin", async () => {
  const { alice, bob, carol, ok, run, connect, get, review, job } = await jobsApp();
  const bobs = await review(bob, "Bob's");
  const forAlice = await review(bob, "Bob's, for alice to stop");
  const tab = new Subscriber("bob", await connect(bob));
  const { surfaceId: runView } = await ok<Json>(bob, OpenRun, { run: bobs });
  await tab.until(() => tab.model(runView)?.run?.status === "running");

  // not carol's to see, so not hers to cancel
  expect((await run(carol, CancelJob, { job: job(bobs) })).status).toBe(404);
  const cancelled = await ok<JobInfo>(bob, CancelJob, { job: job(bobs) });
  expect(cancelled).toMatchObject({ id: job(bobs), fragment: ID, status: "cancelled" });
  // the fragment's own views follow
  await tab.until(() => tab.model(runView)?.run?.status === "cancelled");
  expect((await ok<Json[]>(bob, ListRuns)).find((x) => x.run === bobs).status).toBe("cancelled");
  expect((await get(bob, job(bobs))).log.some((l) => l.text.startsWith("cancel"))).toBe(true);
  // an ended run stays as it ended
  expect(await ok<JobInfo>(bob, CancelJob, { job: job(bobs) })).toMatchObject({
    status: "cancelled",
  });

  expect(await ok<JobInfo>(alice, CancelJob, { job: job(forAlice) })).toMatchObject({
    status: "cancelled",
  });
  expect((await ok<Json[]>(bob, ListRuns)).find((x) => x.run === forAlice).status).toBe(
    "cancelled",
  );
}, 60_000);

test("an agent's run is marked with it, and that agent alone cancels it", async () => {
  const { alice, agent, other, ok, run, list, review, job } = await jobsApp();
  const its = await review(agent, "The assistant's");
  const alices = await review(alice, "Alice's own");
  expect((await list(agent)).find((j) => j.id === job(its))).toMatchObject({
    starter: "alice",
    agent: "assistant",
  });
  expect((await list(alice)).find((j) => j.id === job(alices))?.agent).toBeUndefined();
  // not its user's own run, not another agent's
  expect((await run(agent, CancelJob, { job: job(alices) })).status).toBe(403);
  expect((await run(other, CancelJob, { job: job(its) })).status).toBe(403);
  expect(await ok<JobInfo>(agent, CancelJob, { job: job(its) })).toMatchObject({
    status: "cancelled",
  });
}, 60_000);

test("a member's Jobs list goes stale as their run moves on; its starter is told when it ends", async () => {
  const { alice, bob, ok, connect, review, job } = await jobsApp();
  const b = new Subscriber("bob", await connect(bob));
  const a = new Subscriber("alice", await connect(alice));
  await ok(alice, ShowWorkbench);
  const notes = (tab: Subscriber, user: string) =>
    ((tab.model(dialogsView(user)) as Json)?.notifications ?? []) as Json[];
  const { surfaceId } = await ok<{ surfaceId: string }>(bob, ShowJobs);
  expect(surfaceId).toBe(jobsView("bob"));
  await b.until(() => Array.isArray(b.model(surfaceId)?.jobs));
  // as its panel does: a stale list reads again
  const changed = async <T>(act: () => Promise<T>) => {
    const stale = b.model(surfaceId).stale ?? 0;
    const out = await act();
    await b.until(() => (b.model(surfaceId).stale ?? 0) > stale);
    expect(await b.act(surfaceId, "refresh")).toEqual({ ok: true });
    return out;
  };
  const r = await changed(() => review(bob));
  await b.until(() => b.model(surfaceId).jobs.some((j: Json) => j.id === job(r)));

  await changed(() => ok(bob, AnswerRequest, { run: r, key: "approved", value: true }));
  await b.until(
    () => b.model(surfaceId).jobs.find((j: Json) => j.id === job(r))?.status === "complete",
  );
  // (beside the notification of the run's request, #788)
  const ended = () => notes(b, "bob").filter((n) => n.message.includes("has ended"));
  await b.until(() => ended().length === 1);
  expect(ended()[0]).toMatchObject({
    level: "info",
    actions: [{ command: OpenJob.id, args: { job: job(r) } }],
  });
  expect(ended()[0].message).toBe(`“review ${r}” has ended: Approve this? Approved. (bob)`);
  expect(notes(a, "alice")).toEqual([]);
}, 60_000);

test("a run that ends on its timer, while nobody acts on the runtime, tells its starter (statewalker-platform#454)", async () => {
  const { bob, ok, connect, job } = await jobsApp();
  const b = new Subscriber("bob", await connect(bob));
  await ok(bob, ShowWorkbench);
  const notes = () => ((b.model(dialogsView("bob")) as Json)?.notifications ?? []) as Json[];
  const { run: r } = await ok<Json>(bob, StartRun, { process: "nap" });
  // its timer ends it: nobody calls the runtime meanwhile. By the clock ten seconds go by, for a
  // job that went well at once is not told (statewalker-platform#940)
  const now = Date.now.bind(Date);
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now() + 10_000);
  try {
    await b.until(() => notes().length === 1, 15_000);
  } finally {
    clock.mockRestore();
  }
  expect(notes()[0]).toMatchObject({
    level: "success",
    actions: [{ command: OpenJob.id, args: { job: job(r) } }],
  });
}, 60_000);
