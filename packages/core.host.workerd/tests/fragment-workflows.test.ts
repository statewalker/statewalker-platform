// Fragments' Workflows on workerd (statewalker/statewalker-root#879): a test application's Worker
// (tests/fixtures/entry-flows.ts, bundled by Rolldown as the platform's builds do) under real
// `workerd serve`, from the config `workerdConfig` generates with the catalog's Workflows
// (`catalogWorkflows`), driven through the edge as any caller drives it. A test fragment starts
// its Workflow through `ctx.workflows` and follows it to the end; workerd stopped and started again
// mid-run, the instance resumes from its last completed step; another app runtime, or another
// fragment, reaches none of its instances.

import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { flowsTokens } from "@statewalker/core.host/testing";
import { hex } from "@statewalker/core.sdk/access/tokens";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { rolldown } from "rolldown";
import { afterAll, beforeAll, expect, test } from "vitest";
import { catalogWorkflows, workerdConfig } from "../src/index.js";
import { catalog, FLOWS, flowsApp, OTHER } from "./fixtures/flows-catalog.js";
import { groupGone } from "./fixtures/group-gone.js";

const require = createRequire(import.meta.url);

// biome-ignore lint/suspicious/noExplicitAny: JSON replies
type Json = any;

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
  const dir = mkdtempSync(join(tmpdir(), "fragment-workflows-workerd-"));
  const build = await rolldown({
    input: join(import.meta.dirname, "fixtures", "entry-flows.ts"),
    platform: "browser",
    external: ["cloudflare:workers"],
    resolve: {
      conditionNames: ["source", "workerd", "worker", "browser", "import", "module", "default"],
    },
    logLevel: "silent",
  });
  await build.write({ file: join(dir, "worker.js"), format: "esm", inlineDynamicImports: true });
  await build.close();
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const keys = generateKeypair();
  const { capnp, args, disks } = workerdConfig({
    name: "flows",
    modules: [{ name: "worker.js", esModule: "worker.js" }],
    compatibilityDate: "2026-11-01",
    address: `127.0.0.1:${port}`,
    data: join(dir, "data"),
    vars: {
      AUTH_PUBLIC_KEY: hex(keys.publicKey),
      AUTH_SECRET_KEY: hex(keys.secretKey),
      AUTH_DEV: "1",
    },
    workflows: catalogWorkflows(catalog),
  });
  for (const disk of disks) mkdirSync(disk, { recursive: true });
  writeFileSync(join(dir, "config.capnp"), capnp);
  start = async () => {
    proc = spawn(require.resolve("workerd/bin/workerd"), args(join(dir, "config.capnp")), {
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
}, 120_000);
afterAll(() => stop());

/** A runtime method through the edge, as `user`. */
async function call(user: string, runtime: string, method: string, ...args: unknown[]) {
  const login = await fetch(`${base}/auth/dev-login`, {
    method: "POST",
    body: JSON.stringify({ user }),
  });
  const { token } = (await login.json()) as { token: string };
  const res = await fetch(`${base}/api/runtime/${method}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify({ name: runtime, args }),
  });
  const body = (await res.json()) as {
    value?: Json;
    error?: { code: string; message: string; data?: unknown };
  };
  if (res.status !== 200 || body.error)
    throw new Error(body.error?.message ?? `HTTP ${res.status}`);
  return body.value;
}

const on = (owner: string, fragment = FLOWS) => {
  const runtime = `${owner}/flows`;
  const t = flowsTokens(fragment);
  const run = (c: { id: string }, args: object) => call(owner, runtime, "run", c.id, args);
  return {
    create: () => call(owner, runtime, "create", { id: runtime, owner, application: flowsApp.id }),
    start: (id: string, nap: string) => run(t.Start, { id, nap }),
    status: async (id: string) => ((await run(t.Status, { id })) as Json)?.status as string,
    output: async (id: string) => ((await run(t.Status, { id })) as Json)?.output,
    send: (id: string, value: string) => run(t.Send, { id, value }),
    terminate: (id: string) => run(t.Terminate, { id }),
    counts: (id: string) => run(t.Counts, { id }) as Promise<Record<string, number>>,
  };
};

const until = async (check: () => Promise<boolean>, ms = 30_000) => {
  for (const end = Date.now() + ms; !(await check()) && Date.now() < end; )
    await new Promise((r) => setTimeout(r, 100));
  expect(await check()).toBe(true);
};

test("on workerd: a fragment's Workflow runs to the end, and resumes after a restart mid-run", async () => {
  const alice = on("alice");
  await alice.create();
  expect(await alice.start("job-1", "4 seconds")).toBe("job-1");
  await until(async () => (await alice.counts("job-1")).one === 1);
  expect(await alice.counts("job-1")).toEqual({ one: 1, two: 0 }); // asleep

  // workerd stops while the instance sleeps, and starts again over the same disk
  await stop();
  await start();
  await until(async () => (await alice.counts("job-1")).two === 1);
  expect(await alice.status("job-1")).toBe("waiting"); // for its event
  await alice.send("job-1", "yes");
  await until(async () => (await alice.status("job-1")) === "complete");
  expect(await alice.output("job-1")).toEqual({
    one: 1,
    two: 1,
    go: "yes",
    runtime: "alice/flows",
  });
  // each step ran once: the one completed before the restart came back from storage
  expect(await alice.counts("job-1")).toEqual({ one: 1, two: 1 });
}, 120_000);

test("on workerd: another app runtime, or another fragment, reaches none of its instances", async () => {
  const alice = on("alice");
  const bob = on("bob");
  await bob.create();
  await alice.start("job-2", "1 hour");
  await until(async () => (await alice.status("job-2")) === "waiting");
  await expect(bob.status("job-2")).rejects.toThrow(/not_found/);
  await expect(bob.terminate("job-2")).rejects.toThrow(/not_found/);
  await expect(on("alice", OTHER).status("job-2")).rejects.toThrow(/not_found/);
  await expect(on("alice", OTHER).terminate("job-2")).rejects.toThrow(/not_found/);
  expect(await alice.status("job-2")).toBe("waiting");
  await alice.terminate("job-2");
  expect(await alice.status("job-2")).toBe("terminated");
}, 120_000);
