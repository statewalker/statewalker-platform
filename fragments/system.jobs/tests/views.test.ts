// The Jobs views and the starter's notification (statewalker/statewalker-root#880), on the test
// application (app.ts): a member's Jobs list shows the jobs they see and goes stale when one moves
// on, a refresh reading it again as them; a job's view shows its progress, its log caught up from
// its last stamp, its result, and cancels it; another member's page gets neither. When a job
// ends, its starter alone is notified, with a button that opens its view.

import { Subscriber } from "@statewalker/core.host/testing";
import { dialogsView, SetSetting, ShowWorkbench } from "@statewalker/system.workbench/api";
import { afterEach, expect, test } from "vitest";
import { GetJob, type JobDetail, jobsView, jobView, OpenJob, ShowJobs } from "../src/api.js";
import { start, until } from "./app.js";
import { Go, StartWork } from "./stand-in.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
type Json = any;

let app: Awaited<ReturnType<typeof start>> | undefined;
afterEach(async () => {
  await app?.h.close();
  app = undefined;
});

async function pages() {
  app = await start();
  const { alice, bob, ok, connect } = app;
  const a = new Subscriber("alice", await connect(alice));
  const b = new Subscriber("bob", await connect(bob));
  const work = async (token: string, args: object) =>
    (await ok<{ job: string }>(token, StartWork, { steps: 2, ...args })).job;
  const get = (token: string, job: string) => ok<JobDetail>(token, GetJob, { job });
  return { ...app, a, b, work, get };
}

test("a member's Jobs list shows their jobs, goes stale as one moves on, and reads again", async () => {
  const { alice, bob, ok, a, b, work, get } = await pages();
  const job = await work(alice, { title: "Export notes", gate: true });
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, ShowJobs);
  expect(surfaceId).toBe(jobsView("alice"));
  await a.until(() => a.model(surfaceId)?.jobs?.length === 1);
  const model = a.model(surfaceId) as Json;
  expect(model.title).toBe("Jobs");
  expect(model.labels["jobs.cancel"]).toBe("Cancel");
  expect(model.jobs[0]).toMatchObject({ id: job, title: "Export notes", starter: "alice" });
  // bob's page gets nothing of alice's
  expect(b.model(surfaceId)).toBeUndefined();
  await ok(bob, ShowJobs);
  await b.until(() => Array.isArray(b.model(jobsView("bob"))?.jobs));
  expect(b.model(jobsView("bob")).jobs).toEqual([]);

  const stale = a.model(surfaceId).stale ?? 0;
  await ok(alice, Go, { job });
  await a.until(() => (a.model(surfaceId).stale ?? 0) > stale);
  await until(async () => (await get(alice, job)).progress?.done === 1);
  expect(await a.act(surfaceId, "refresh")).toEqual({ ok: true });
  await a.until(() => a.model(surfaceId).jobs[0]?.progress?.done === 1);
}, 60_000);

test("a job's view shows its progress and log, catches up from its stamp, and cancels it", async () => {
  const { alice, ok, a, b, work, get } = await pages();
  const job = await work(alice, { title: "Re-index", gate: true });
  await ok(alice, Go, { job });
  await until(async () => (await get(alice, job)).log.length === 1);
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, OpenJob, { job });
  expect(surfaceId).toBe(jobView("alice", job));
  await a.until(
    () => a.model(surfaceId)?.job?.log?.length === 1 && a.model(surfaceId).title === "Re-index",
  );
  expect(a.model(surfaceId)).toMatchObject({
    title: "Re-index",
    job: { id: job, progress: { done: 1, total: 2 }, stamp: 1 },
  });
  expect(b.model(surfaceId)).toBeUndefined();

  await ok(alice, Go, { job });
  await until(async () => (await get(alice, job)).log.length === 2);
  expect(await a.act(surfaceId, "refresh")).toEqual({ ok: true });
  await a.until(() => a.model(surfaceId).job.log.length === 2);
  expect(a.model(surfaceId).job.log.map((l: Json) => l.text)).toEqual([
    "step 1 of 2",
    "step 2 of 2",
  ]);
  await until(async () => (await get(alice, job)).status === "complete");

  // another job, cancelled from its view
  const other = await work(alice, { title: "Wait", gate: true });
  const view = (await ok<{ surfaceId: string }>(alice, OpenJob, { job: other })).surfaceId;
  await a.until(() => a.model(view)?.job?.id === other);
  expect(await a.act(view, "cancel")).toEqual({ ok: true });
  await a.until(() => a.model(view).job.status === "cancelled");
}, 60_000);

test("when a job ends, its starter alone is notified, with a button that opens it", async () => {
  const { alice, bob, ok, a, b, work, get } = await pages();
  await ok(alice, ShowWorkbench);
  const notes = (tab: Subscriber, user: string) =>
    ((tab.model(dialogsView(user)) as Json)?.notifications ?? []) as Json[];
  const job = await work(bob, { title: "Bob's export", steps: 1 });
  await until(async () => (await get(bob, job)).status === "complete");
  await b.until(() => notes(b, "bob").length === 1);
  expect(notes(b, "bob")[0]).toMatchObject({
    level: "success",
    actions: [{ command: OpenJob.id, args: { job } }],
  });
  expect(notes(b, "bob")[0].message).toContain("Bob's export");
  expect(notes(a, "alice")).toEqual([]);

  const failed = await work(bob, { title: "Doomed", fail: true });
  await until(async () => (await get(bob, failed)).status === "errored");
  await b.until(() => notes(b, "bob").length === 2);
  expect(notes(b, "bob").find((n) => n.message.includes("Doomed"))).toMatchObject({
    level: "error",
  });
}, 60_000);

test("a job's end follows its setting: not told, or in the bell's list alone", async () => {
  const { alice, bob, ok, b, work, get } = await pages();
  await ok(alice, ShowWorkbench);
  const notes = () => ((b.model(dialogsView("bob")) as Json)?.notifications ?? []) as Json[];
  const ended = async (title: string, value: string) => {
    await ok(alice, SetSetting, { key: "system.jobs/notify", value });
    const job = await work(bob, { title, steps: 1 });
    await until(async () => (await get(bob, job)).status === "complete");
    await new Promise((r) => setTimeout(r, 300)); // the notification follows the end
  };
  await ended("Dropped", "off");
  await ended("Listed", "bell");
  await b.until(() => notes().length > 0);
  expect(notes()).toHaveLength(1);
  expect(notes()[0]).toMatchObject({ quiet: true });
  expect(notes()[0].message).toContain("Listed");
}, 60_000);

// Each view reloads on `JobsChanged` (no `Views.list` by hand): a job's view is marked stale when
// its own job moves on, never for another job's change.
test("a job's view goes stale when its own job moves on, not when another one does", async () => {
  const { alice, ok, a, work } = await pages();
  const job = await work(alice, { title: "Mine", gate: true });
  const other = await work(alice, { title: "Other", gate: true });
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, OpenJob, { job });
  await a.until(() => a.model(surfaceId)?.labels && a.model(surfaceId).title === "Mine");
  const list = (await ok<{ surfaceId: string }>(alice, ShowJobs)).surfaceId;
  await a.until(() => a.model(list)?.stale);
  const before = a.model(surfaceId).stale ?? 0;
  const listed = a.model(list).stale;
  await ok(alice, Go, { job: other });
  // the other job's change reached the hub (the list went stale): this view stays as it was
  await a.until(() => a.model(list).stale > listed);
  await new Promise((r) => setTimeout(r, 200));
  expect(a.model(surfaceId).stale ?? 0).toBe(before);
  await ok(alice, Go, { job });
  await a.until(() => (a.model(surfaceId).stale ?? 0) > before);
  expect(a.model(surfaceId).title).toBe("Mine");
}, 60_000);
