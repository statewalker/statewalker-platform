// Shares CI's tests between jobs of about the same length. Nothing is left out: every package with a
// `test` script is in one `unit` job, and every entry of ci-hosts.mjs in one `hosts` job.
//
//   node scripts/ci-jobs.mjs plan           the jobs, as the outputs `unit` and `hosts` of a CI step
//   node scripts/ci-jobs.mjs unit <n>       runs the tests of the packages of unit job <n>
//   node scripts/ci-jobs.mjs hosts <n>      builds what host job <n> needs, then does its runs in turn
//
// A run starts from the folder as the build left it: what the run before it added there and git ignores
// (data/, built Workers) is removed.

import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HOST_RUNS } from "./ci-hosts.mjs";

const ROOT = resolve(import.meta.dirname, "..");

/** How many jobs share the packages' tests. */
export const UNIT_JOBS = 6;
/** The most seconds of runs in one host job; its checkout, install and build take about 90 more. */
export const HOST_JOB_SECONDS = 270;

// Seconds, from CI's logs of 2026-12-31. They only balance the jobs: a wrong one makes a job longer
// than the others, never skips a test. A suite or a run that is not listed counts as the default.
const UNIT_DEFAULT = 15;
const UNIT_SECONDS = {
  "apps/code-studio": 362,
  "fragments/org.statewalker.scripts": 173,
  "fragments/org.statewalker.fsm-process": 170,
  "apps/chat": 122,
  "fragments/system.agents": 112,
  "fragments/org.statewalker.deploy": 96,
  "apps/kitchen-sink": 84,
  "fragments/org.statewalker.ocr": 81,
  "fragments/org.statewalker.search": 79,
  "apps/assistant": 73,
  "fragments/org.statewalker.git": 71,
  "apps/processes": 65,
  "apps/files": 64,
  "fragments/org.statewalker.reports": 52,
  "fragments/org.statewalker.build-tests": 46,
  "fragments/org.statewalker.notes": 46,
  "fragments/org.statewalker.build": 45,
  "fragments/org.statewalker.file-sync": 43,
  "fragments/org.statewalker.build-astro": 42,
  "fragments/org.statewalker.build-fragment": 41,
  "packages/devkit.app.node": 40,
  "fragments/org.statewalker.build-notebooks": 38,
  "fragments/org.statewalker.sites": 38,
  "fragments/org.statewalker.typescript": 35,
  "fragments/org.statewalker.peershare": 34,
  "fragments/org.statewalker.hello": 34,
  "fragments/org.statewalker.build-bundle": 32,
  "fragments/org.statewalker.doc-versions": 32,
  "fragments/org.statewalker.pdf": 30,
  "packages/core.shell.browser": 28,
};
/** Suites shared between that many jobs, by Vitest's --shard: whole, one would outlast the others.
 * Their tests wait for hosts and time out on a busy machine, so a shard runs alone, before the rest
 * of its job. */
const UNIT_SHARDS = { "apps/code-studio": 2 };
/** The suites that run at once, but for a shard, do about this many seconds of work in one. */
const AT_ONCE = 2;
const HOST_DEFAULT = 14;
const HOST_SECONDS = {
  "fsm-process conformance (browser)": 235,
  "code-studio (browser)": 198,
  "files (browser)": 171,
  "fsm-process conformance (cellb)": 167,
  "code-studio agents (bun)": 125,
  "fsm-process conformance (node)": 107,
  "fsm-process conformance (workerd)": 104,
  "kitchen-sink (cellb)": 102,
  "many sessions (cloudflare)": 97,
  "fsm-process conformance (bun)": 95,
  "scripts (bun)": 83,
  "kitchen-sink (browser)": 80,
  "kitchen sink views (browser)": 130,
  "scripts (cellb)": 80,
  "scripts (cloudflare)": 79,
  "scripts (browser)": 79,
  "PDF set (bun)": 75,
  "PDF set (browser)": 74,
  "agents tools (bun)": 73,
  "PDF set (cloudflare)": 72,
  "PDF set (cellb)": 72,
  "scripts (workerd)": 71,
  "many sessions (cellb)": 69,
  "code-studio wiki (browser)": 65,
  "PDF set (workerd)": 64,
  "notes (browser)": 63,
  "many sessions (bun)": 62,
  "code-studio agents (browser)": 61,
  "peershare (browser)": 58,
  "many sessions (workerd)": 52,
  "processes (browser)": 52,
  "deployments (browser)": 46,
  "sandbox (browser)": 45,
};

/** @param {import("./ci-hosts.mjs").HostRun} run */
export const nameOf = (run) => `${run.app} (${run.host})`;
/** @param {import("./ci-hosts.mjs").HostRun} run */
export const dirOf = (run) => run.dir ?? `apps/${run.app}`;

/** The folders of the workspace's packages that have a `test` script. */
export function testedPackages() {
  const dirs = ["packages", "fragments", "apps"].flatMap((parent) =>
    readdirSync(join(ROOT, parent)).map((name) => `${parent}/${name}`),
  );
  // the create-fragment skill's reference fragment, a package of the workspace too
  return [...dirs, ".claude/skills/create-fragment/template"].filter((dir) => {
    const file = join(ROOT, dir, "package.json");
    return existsSync(file) && JSON.parse(readFileSync(file, "utf8")).scripts?.test;
  });
}

/** The unit jobs: each a list of suites (a package's folder, or a shard of it), the longest first. */
export function unitJobs() {
  const suites = testedPackages().flatMap((dir) => {
    const shards = UNIT_SHARDS[dir] ?? 1;
    const whole = UNIT_SECONDS[dir] ?? UNIT_DEFAULT;
    const seconds = shards > 1 ? (whole / shards) * AT_ONCE : whole;
    return Array.from({ length: shards }, (_, i) => ({
      dir,
      seconds,
      ...(shards > 1 && { shard: `${i + 1}/${shards}` }),
    }));
  });
  const jobs = Array.from({ length: UNIT_JOBS }, () => ({ seconds: 0, suites: [] }));
  for (const suite of suites.sort((a, b) => b.seconds - a.seconds)) {
    const job = jobs.reduce((least, j) => (j.seconds < least.seconds ? j : least));
    job.suites.push(suite);
    job.seconds += suite.seconds;
  }
  return jobs;
}

/** The host jobs: runs of one folder together, as they need the same packages built. */
export function hostJobs(runs = HOST_RUNS) {
  const seconds = (run) => HOST_SECONDS[nameOf(run)] ?? HOST_DEFAULT;
  const jobs = [];
  for (const dir of new Set(runs.map(dirOf))) {
    const own = [];
    for (const run of runs
      .filter((r) => dirOf(r) === dir)
      .sort((a, b) => seconds(b) - seconds(a))) {
      let job = own.find((j) => j.seconds + seconds(run) <= HOST_JOB_SECONDS);
      if (!job) {
        job = { dir, seconds: 0, runs: [] };
        own.push(job);
      }
      job.runs.push(run);
      job.seconds += seconds(run);
    }
    jobs.push(...own);
  }
  return jobs;
}

function sh(command, args, options = {}) {
  console.log(`$ ${command} ${args.join(" ")}`);
  return spawnSync(command, args, { cwd: ROOT, stdio: "inherit", ...options }).status === 0;
}

/** The files and folders git ignores in a package's folder, relative to it. */
function ignoredIn(dir) {
  const args = ["ls-files", "--others", "--ignored", "--exclude-standard", "--directory"];
  const listed = spawnSync("git", args, { cwd: join(ROOT, dir), encoding: "utf8" });
  return listed.stdout.split("\n").filter(Boolean);
}

function main([command, index]) {
  if (command === "plan") {
    const unit = unitJobs().map((_, i) => ({ index: i, name: `${i + 1}` }));
    const hosts = hostJobs().map((job, i) => ({
      index: i,
      name: `${job.dir.split("/")[1]}: ${job.runs.map(nameOf).join(", ")}`.slice(0, 90),
      chromium: job.runs.some((r) => r.host === "browser" || r.chromium),
      bun: job.runs.some((r) => r.host === "bun"),
    }));
    const text = `unit=${JSON.stringify(unit)}\nhosts=${JSON.stringify(hosts)}\n`;
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, text);
    console.log(text);
    return true;
  }
  if (command === "unit") {
    const { suites } = unitJobs()[Number(index)];
    const whole = suites.filter((s) => !s.shard).flatMap((s) => ["--filter", `./${s.dir}`]);
    const passed = suites
      .filter((s) => s.shard)
      .map((s) =>
        sh("pnpm", ["--filter", `./${s.dir}`, "exec", "vitest", "run", `--shard=${s.shard}`]),
      );
    // The packages' dist/ are built, so their order does not matter. Three at once: with four, tests
    // that take seconds alone met their time limits (2026-12-31).
    passed.push(
      sh("pnpm", [...whole, "-r", "--no-sort", "--workspace-concurrency=3", "run", "test"]),
    );
    return passed.every(Boolean);
  }
  if (command === "hosts") {
    const { dir, runs } = hostJobs()[Number(index)];
    const filters = runs.map((r) => {
      const name = r.package ?? `@statewalker/${r.app}.app`;
      return `${name}${r.self ? "..." : "^..."}`;
    });
    if (!sh("pnpm", [...new Set(filters)].flatMap((f) => ["--filter", f]).concat("run", "build")))
      return false;
    const built = new Set(ignoredIn(dir));
    const failed = [];
    for (const run of runs) {
      console.log(`::group::${nameOf(run)}`);
      const started = Date.now();
      const ok = run.vitest
        ? sh("pnpm", ["exec", "vitest", "run", run.vitest], {
            cwd: join(ROOT, dir),
            env: { ...process.env, AGENTS_HOSTS: run.host },
          })
        : sh(
            "node",
            [
              ...(run.script ?? "scripts/run.ts").split(" "),
              run.host,
              ...(run.args?.split(" ") ?? []),
            ],
            { cwd: join(ROOT, dir) },
          );
      const data = join(ROOT, dir, "data");
      if (!ok && process.env.SCREENSHOTS && existsSync(data))
        for (const file of readdirSync(data).filter((f) => f.endsWith(".png")))
          cpSync(join(data, file), join(process.env.SCREENSHOTS, nameOf(run), file));
      for (const path of ignoredIn(dir))
        if (!built.has(path)) rmSync(join(ROOT, dir, path), { recursive: true, force: true });
      console.log("::endgroup::");
      const took = `${Math.round((Date.now() - started) / 1000)}s`;
      console.log(ok ? `✓ ${nameOf(run)} ${took}` : `::error::${nameOf(run)} failed after ${took}`);
      if (!ok) failed.push(nameOf(run));
    }
    if (failed.length) console.log(`Failed: ${failed.join(", ")}`);
    return failed.length === 0;
  }
  console.error("Usage: node scripts/ci-jobs.mjs plan | unit <n> | hosts <n>");
  return false;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2)) ? 0 : 1;
