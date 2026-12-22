// Workflows on the workerd host (statewalker/statewalker-root#877): the config `workerdConfig`
// generates runs workerd's own Workflows engine (`--experimental`, the engine service on
// `/workerd/workflows.js`, its namespaces and disk, the Workflow's binding). A Workflow of a test
// Worker (tests/fixtures/workflow-worker.js) runs under `workerd serve` through its steps, a
// sleep and an event; workerd stopped during the sleep and started again over the same disk, the
// instance resumes from its last completed step, which does not run again.

import { type ChildProcess, spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { workerdConfig } from "../src/index.js";
import { groupGone } from "./fixtures/group-gone.js";

const require = createRequire(import.meta.url);

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

let base = "";
let proc: ChildProcess | undefined;
let start: () => Promise<void>;

const stop = async () => {
  const p = proc;
  proc = undefined;
  if (!p?.pid) return;
  const gone = new Promise((r) => p.once("exit", r));
  try {
    process.kill(-p.pid, "SIGTERM");
  } catch {
    return; // gone already
  }
  await gone;
  await groupGone(p.pid);
};

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "workflows-workerd-"));
  copyFileSync(join(import.meta.dirname, "fixtures", "workflow-worker.js"), join(dir, "worker.js"));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const { capnp, args, disks } = workerdConfig({
    name: "flows",
    modules: [{ name: "worker.js", esModule: "worker.js" }],
    compatibilityDate: "2026-11-01",
    address: `127.0.0.1:${port}`,
    data: join(dir, "data"),
    durableObjects: [{ binding: "COUNTER", className: "Counter" }],
    workflows: [{ binding: "FLOW", name: "flow", className: "Flow" }],
  });
  for (const disk of disks) mkdirSync(disk, { recursive: true });
  writeFileSync(join(dir, "config.capnp"), capnp);
  start = async () => {
    proc = spawn(require.resolve("workerd/bin/workerd"), [...args(join(dir, "config.capnp"))], {
      stdio: ["ignore", "ignore", "inherit"],
      detached: true,
    });
    for (let i = 0; i < 300; i++) {
      try {
        await fetch(`${base}/`);
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    throw new Error("workerd did not start");
  };
  await start();
}, 60_000);
afterAll(() => stop());

// biome-ignore lint/suspicious/noExplicitAny: JSON replies
const get = async (path: string): Promise<any> => (await fetch(`${base}${path}`)).json();
const until = async (check: () => Promise<boolean>, ms = 20_000) => {
  for (const end = Date.now() + ms; !(await check()) && Date.now() < end; )
    await new Promise((r) => setTimeout(r, 50));
  expect(await check()).toBe(true);
};

test("a Workflow runs its steps, a sleep and an event; a restart mid-run resumes from its last completed step", async () => {
  expect(await get("/create?id=run-1&nap=4%20seconds")).toBe("run-1");
  await until(async () => (await get("/counts?id=run-1")).one === 1);
  expect(await get("/counts?id=run-1")).toEqual({ one: 1 }); // asleep: step two not yet

  // workerd stops while the instance sleeps, and starts again over the same disk
  await stop();
  await start();
  await until(async () => (await get("/counts?id=run-1")).two === 1);
  expect((await get("/status?id=run-1")).status).toBe("waiting"); // for its event

  expect(await get("/event?id=run-1&v=yes")).toBe(true);
  await until(async () => (await get("/status?id=run-1")).status === "complete");
  expect(await get("/status?id=run-1")).toEqual({
    status: "complete",
    output: { one: "first", two: "second", go: "yes" },
  });
  // each step ran once: the one completed before the restart came back from storage
  expect(await get("/counts?id=run-1")).toEqual({ one: 1, two: 1 });
}, 60_000);
