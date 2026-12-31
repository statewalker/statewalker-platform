// CI's jobs share the packages' tests and the runs on hosts (scripts/ci-jobs.mjs): each is in exactly
// one job, whatever the recorded times say, so that a new package or run is never left out.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { expect, test } from "vitest";
import { HOST_RUNS } from "../scripts/ci-hosts.mjs";
import { dirOf, hostJobs, nameOf, testedPackages, unitJobs } from "../scripts/ci-jobs.mjs";

const ROOT = resolve(import.meta.dirname, "..");

test("every package of the workspace with tests is in one unit job, or in each of its shards'", () => {
  const listed = execFileSync("pnpm", ["-r", "ls", "--depth", "-1", "--json"], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 1e8,
  });
  const workspace = (JSON.parse(listed) as { path: string }[])
    .map(({ path }) => relative(ROOT, path))
    .filter((dir) => dir !== "")
    .filter(
      (dir) => JSON.parse(readFileSync(join(ROOT, dir, "package.json"), "utf8")).scripts.test,
    );
  expect([...testedPackages()].sort()).toEqual(workspace.sort());
  const suites = unitJobs().flatMap((job) => job.suites);
  expect([...new Set(suites.map((suite) => suite.dir))].sort()).toEqual(workspace.sort());
  for (const dir of workspace) {
    const shards = suites.filter((suite) => suite.dir === dir).map((suite) => suite.shard);
    const all = shards.map((_, i) => `${i + 1}/${shards.length}`);
    expect(shards.sort()).toEqual(shards.length === 1 ? [undefined] : all);
  }
});

test("every run on a host is in one job, under a name of its own", () => {
  const names = HOST_RUNS.map(nameOf);
  expect(new Set(names).size).toBe(names.length);
  expect(
    hostJobs()
      .flatMap((job) => job.runs.map(nameOf))
      .sort(),
  ).toEqual(names.sort());
});

test("a run names a folder and a script that exist", () => {
  const missing = HOST_RUNS.map((run) =>
    join(dirOf(run), run.vitest ?? run.script?.split(" ")[0] ?? "scripts/run.ts"),
  ).filter((file) => !existsSync(join(ROOT, file)));
  expect(missing).toEqual([]);
});

test("the runs of one job share their folder", () => {
  for (const job of hostJobs()) expect(new Set(job.runs.map(dirOf))).toEqual(new Set([job.dir]));
});
