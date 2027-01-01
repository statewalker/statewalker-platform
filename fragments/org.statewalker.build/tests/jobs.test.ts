// Builds as jobs (statewalker/statewalker-root#882), on the test application in the Node host: a
// build is a job of the fragment's Workflow "build", one step per build task, so it shows in the
// Jobs views of its caller with its progress and log; a build the change stream starts is the
// runtime's own job (admins see it, an editor does not); a build interrupted by a host restart
// resumes from its last completed task by itself; Clean cancels the running build. A build's
// steps act as its starter: once they are no longer a member its next step is refused, and once
// they may only read, its tasks write nothing more. A Build waiting while the runtime's workspace
// is replaced (a fragment installed) is answered, and its job goes on.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineFragment } from "@statewalker/core.sdk";
import { StatFile } from "@statewalker/system.files/api";
import jobsFragment from "@statewalker/system.jobs";
import { GetJob, type JobDetail, type JobInfo, ListJobs } from "@statewalker/system.jobs/api";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  Build,
  type BuildInfo,
  BuildStatus,
  CleanBuild,
  ID,
  ListProblems,
  type ProjectProblem,
} from "../src/api.js";
import { Builds } from "../src/builds.js";
import { start, until } from "./app.js";
import { runs, UPPER } from "./stand-in.js";

const SITE = "resource://w/site";
/** A fragment to install while a build runs: the runtime's workspace is replaced. */
const extra = defineFragment({ id: "org.statewalker.build.tests-extra" });
const FILES = ["a.txt", "b.txt", "c.txt", "d.txt"];

let app: Awaited<ReturnType<typeof start>> | undefined;
beforeEach(() => runs.clear());
afterEach(async () => {
  await app?.h.close();
  app = undefined;
});

/** A project of four sources, each task waiting `delay` ms, and `after` ms once it wrote. */
async function site(delay = 0, data?: string, after = 0) {
  // with system.jobs, where people follow jobs (it tells a starter when theirs ends), and a
  // fragment offered to install while a build runs
  app = await start(["w"], [jobsFragment], { ...(data ? { data } : {}), offered: [extra] });
  const { alice, write } = app;
  const builders = [delay || after ? { id: UPPER, delay, after } : UPPER];
  await write(alice, `${SITE}/.project/manifest.json`, JSON.stringify({ name: "site", builders }));
  for (const f of FILES) await write(alice, `${SITE}/${f}`, `${f}\n`);
  return app;
}

type App = Awaited<ReturnType<typeof site>>;

const jobs = async (a: App, token = a.alice) =>
  (await a.ok<{ jobs: JobInfo[] }>(token, ListJobs, {})).jobs.filter((j) => j.fragment === ID);
const job = (a: App, id: string) => a.ok<JobDetail>(a.alice, GetJob, { job: id });
const builtAt = async (a: App, path: string) =>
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

test("a build that the page starts by itself is the runtime's own job too: its member is told nothing", async () => {
  const a = await site();
  const { builds } = await a.ok<{ builds: BuildInfo[] }>(a.alice, Build, {
    project: "site",
    unasked: true,
  });
  expect(builds[0]).toMatchObject({ state: "ok" });
  expect((await jobs(a)).map((j) => j.starter)).toEqual([""]);
  // it asks for what the caller may do, as any other
  const held = await a.run(a.carol, Build, { project: "site", unasked: true });
  expect(held.status).not.toBe(200);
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
  for (const f of FILES) expect(await builtAt(a, f)).toBe(true);
  // the tasks done before the restart did not run again (at most the one in flight did)
  expect(total()).toBeLessThanOrEqual(FILES.length + 1);
  const { builds } = await a.ok<{ builds: BuildInfo[] }>(a.alice, BuildStatus, {
    project: "site",
  });
  // read back from the builder's instance: no problems (its state, "idle" or "ok", is the wake's)
  expect(builds[0]).toMatchObject({ problems: 0, errors: 0 });
  expect(builds[0]?.state).not.toBe("failed");
}, 90_000);

test("an output written right before the host stopped is the build's own after it (#629)", async () => {
  const data = mkdtempSync(join(tmpdir(), "build-jobs-"));
  const a = await site(0, data, 1500);
  void a.run(a.alice, Build, { project: "site" }).catch(() => {});
  await until(() => builtAt(a, "b.txt"), 20_000);
  await a.restart();
  await until(async () => (await jobs(a))[0]?.status === "complete", 30_000);
  const { problems } = await a.ok<{ problems: ProjectProblem[] }>(a.alice, ListProblems, {
    project: "site",
  });
  expect(problems).toEqual([]);
  // and Clean removes it with the others
  await a.ok(a.alice, CleanBuild, { project: "site" });
  for (const f of FILES) expect(await builtAt(a, f)).toBe(false);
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
  for (const f of FILES) expect(await builtAt(a, f)).toBe(false);
}, 60_000);

test("a build's starter no longer a member: its next step is refused, the rest is not built", async () => {
  const a = await site(400);
  void a.run(a.bob, Build, { project: "site" }).catch(() => {});
  await until(async () => ((await jobs(a))[0]?.progress?.done ?? 0) >= 1, 20_000);
  await a.h.api("runtime", "alice/build", "share", "bob", null);
  await until(async () => (await jobs(a))[0]?.status === "errored", 30_000);
  const [ended] = await jobs(a);
  expect(ended?.starter).toBe("bob");
  expect(ended?.error).toMatch(/not a member/);
  const ran = total();
  expect(ran).toBeLessThan(FILES.length);
  const built = await Promise.all(FILES.map((f) => builtAt(a, f)));
  expect(built.filter(Boolean).length).toBeLessThan(FILES.length);
  const { builds } = await a.ok<{ builds: BuildInfo[] }>(a.alice, BuildStatus, {
    project: "site",
  });
  expect(builds[0]?.state).toBe("failed");
}, 60_000);

test("a build's steps write as its starter: once they may only read, its tasks write nothing more", async () => {
  const a = await site(400);
  void a.run(a.bob, Build, { project: "site" }).catch(() => {});
  const bobs = async () => (await jobs(a)).find((j) => j.starter === "bob");
  await until(async () => ((await bobs())?.progress?.done ?? 0) >= 1, 20_000);
  await a.h.api("runtime", "alice/build", "share", "bob", "viewer");
  await until(async () => (await bobs())?.status === "complete", 30_000);
  // the tasks after it found the output folder read-only for bob: each a problem, unwritten
  const built = await Promise.all(FILES.map((f) => builtAt(a, f)));
  expect(built.filter(Boolean).length).toBeLessThan(FILES.length);
  expect(built[0]).toBe(true);
  const { problems } = await a.ok<{ problems: ProjectProblem[] }>(a.alice, ListProblems, {
    project: "site",
  });
  expect(problems.filter((p) => p.severity === "error").length).toBeGreaterThan(0);
  expect(problems.map((p) => p.message).join("\n")).toMatch(/may not write/);
}, 60_000);

test("a Build waiting while the workspace is replaced is answered, and its job goes on", async () => {
  const a = await site(400);
  const building = a.run<{ builds: BuildInfo[] }>(a.alice, Build, { project: "site" });
  await until(async () => ((await jobs(a))[0]?.progress?.done ?? 0) >= 1, 20_000);
  await a.h.api("runtime", "alice/build", "install", extra.id);
  expect((await building).status).toBe(200);
  await until(async () => (await jobs(a))[0]?.status === "complete", 30_000);
  for (const f of FILES) expect(await builtAt(a, f)).toBe(true);
}, 60_000);

test("a build asked for right after a file was written builds that file, however late its change is heard", async () => {
  const a = await site();
  await a.ok(a.alice, Build, { project: "site" });
  expect(runs.get("a.txt")).toBe(1);
  const projects = Builds.prototype.projects;
  const late = vi.spyOn(Builds.prototype, "projects").mockImplementationOnce(async function (
    this: Builds,
  ) {
    await new Promise((r) => setTimeout(r, 300));
    return projects.call(this);
  });
  await a.write(a.alice, `${SITE}/a.txt`, "changed\n");
  await a.ok(a.alice, Build, { project: "site" });
  expect(late).toHaveBeenCalled();
  expect(runs.get("a.txt")).toBe(2);
  late.mockRestore();
});
