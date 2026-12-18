// Builds as jobs (statewalker/statewalker-root#882), on the test application in the Node host: a
// build is a job of the fragment's Workflow "build", one step per build task, so it shows in the
// Jobs views of its caller with its progress and log; a build the change stream starts is the
// runtime's own job (admins see it, an editor does not); a build interrupted by a host restart
// resumes from its last completed task by itself; Clean cancels the running build.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StatFile } from "@statewalker/system.files/api";
import jobsFragment from "@statewalker/system.jobs";
import { GetJob, type JobDetail, type JobInfo, ListJobs } from "@statewalker/system.jobs/api";
import { afterEach, beforeEach, expect, test } from "vitest";
import { Build, type BuildInfo, BuildStatus, CleanBuild, ID } from "../src/api.js";
import { start, until } from "./app.js";
import { runs, UPPER } from "./stand-in.js";

const SITE = "resource://w/site";
const FILES = ["a.txt", "b.txt", "c.txt", "d.txt"];

let app: Awaited<ReturnType<typeof start>> | undefined;
beforeEach(() => runs.clear());
afterEach(async () => {
  await app?.h.close();
  app = undefined;
});

/** A project of four sources, each task waiting `delay` ms. */
async function site(delay = 0, data?: string) {
  // with system.jobs, where people follow jobs (it tells a starter when theirs ends)
  app = await start(["w"], [jobsFragment], data ? { data } : {});
  const { alice, write } = app;
  const builders = [delay ? { id: UPPER, delay } : UPPER];
  await write(alice, `${SITE}/.project/manifest.json`, JSON.stringify({ name: "site", builders }));
  for (const f of FILES) await write(alice, `${SITE}/${f}`, `${f}\n`);
  return app;
}

type App = Awaited<ReturnType<typeof site>>;

const jobs = async (a: App, token = a.alice) =>
  (await a.ok<{ jobs: JobInfo[] }>(token, ListJobs, {})).jobs.filter((j) => j.fragment === ID);
const job = (a: App, id: string) => a.ok<JobDetail>(a.alice, GetJob, { job: id });
const built = async (a: App, path: string) =>
  (await a.ok<{ exists: boolean }>(a.alice, StatFile, { uri: `${SITE}/build/${path}` })).exists;
const total = () => [...runs.values()].reduce((n, r) => n + r, 0);

test("a build is a job of its caller: in their Jobs, one step per task, its progress and log", async () => {
  const a = await site();
  const { builds } = await a.ok<{ builds: BuildInfo[] }>(a.alice, Build, { project: "site" });
  expect(builds[0]).toMatchObject({ state: "ok", builder: UPPER });
  // the Build is answered by the job's last step; the job ends right after
  await until(async () => (await jobs(a))[0]?.status === "complete");
  const [listed] = await jobs(a);
  expect(listed).toMatchObject({
    fragment: ID,
    workflow: "build",
    starter: "alice",
    status: "complete",
  });
  expect(listed?.title).toContain("site");
  const detail = await job(a, String(listed?.id));
  // one task per source, each a step of its own
  expect(detail.progress).toEqual({ done: FILES.length, total: FILES.length });
  expect(detail.log.map((l) => l.text)).toEqual(
    expect.arrayContaining([expect.stringContaining("a.txt"), expect.stringContaining("d.txt")]),
  );
  // the build's own caller sees it; bob, an editor, sees none of alice's jobs
  expect(await jobs(a, a.bob)).toEqual([]);
}, 60_000);

test("a build the change stream starts is the runtime's own job: admins see it, an editor not", async () => {
  const a = await site();
  await a.ok(a.alice, Build, { project: "site" });
  await a.write(a.bob, `${SITE}/a.txt`, "again\n");
  await until(async () => (await jobs(a)).filter((j) => j.status === "complete").length === 2);
  const own = (await jobs(a)).find((j) => j.starter === "");
  expect(own).toMatchObject({ workflow: "build", status: "complete" });
  expect(await jobs(a, a.bob)).toEqual([]);
}, 60_000);

test("a build interrupted by a host restart resumes from its last completed task", async () => {
  const data = mkdtempSync(join(tmpdir(), "build-jobs-"));
  const a = await site(400, data);
  // the Build the restart cuts off answers nothing; the job goes on without it
  void a.run(a.alice, Build, { project: "site" }).catch(() => {});
  await until(async () => {
    const [j] = await jobs(a);
    return (j?.progress?.done ?? 0) >= 2 && j;
  }, 20_000);
  await a.restart();
  // nobody asks again: the job resumes by itself after the restart
  await until(async () => (await jobs(a))[0]?.status === "complete", 30_000);
  for (const f of FILES) expect(await built(a, f)).toBe(true);
  // the tasks done before the restart did not run again (at most the one in flight did)
  expect(total()).toBeLessThanOrEqual(FILES.length + 1);
  const { builds } = await a.ok<{ builds: BuildInfo[] }>(a.alice, BuildStatus, {
    project: "site",
  });
  // read back from the builder's instance: no problems (its state, "idle" or "ok", is the wake's)
  expect(builds[0]).toMatchObject({ problems: 0, errors: 0 });
  expect(builds[0]?.state).not.toBe("failed");
}, 90_000);

test("Clean cancels the running build", async () => {
  const a = await site(400);
  const building = a.run<{ builds: BuildInfo[] }>(a.alice, Build, { project: "site" });
  await until(async () => ((await jobs(a))[0]?.progress?.done ?? 0) >= 1, 20_000);
  await a.ok(a.alice, CleanBuild, { project: "site" });
  const [cancelled] = await jobs(a);
  expect(cancelled?.status).toBe("cancelled");
  // the Build waiting on it is answered; no task ran after the cancel, nothing is left built
  expect((await building).status).toBe(200);
  const ran = total();
  expect(ran).toBeLessThan(FILES.length);
  await new Promise((r) => setTimeout(r, 1000));
  expect(total()).toBe(ran);
  for (const f of FILES) expect(await built(a, f)).toBe(false);
}, 60_000);
