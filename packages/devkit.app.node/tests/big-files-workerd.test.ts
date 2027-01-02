// Big files on workerd (statewalker/statewalker-root#1368): a test application's Worker under real
// `workerd serve`, from the config `workerdConfig` generates with its store (`bigFiles`): workerd's
// own R2, in the data folder. What it has to do is tests/fixtures/big-files-checks.ts.

import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { catalogWorkflows, wantsBigFiles, workerdConfig } from "@statewalker/core.host.workerd";
import { hex } from "@statewalker/core.sdk/access/tokens";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { rolldown } from "rolldown";
import { afterAll, beforeAll } from "vitest";
import { bigFilesApp, catalog, doing } from "./fixtures/big-files-catalog.js";
import { bigFilesChecks } from "./fixtures/big-files-checks.js";

const require = createRequire(import.meta.url);

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

const dir = mkdtempSync(join(tmpdir(), "big-files-workerd-"));
let base = "";
let proc: ChildProcess | undefined;
let start: () => Promise<void>;

/** Ends workerd as a crash does: nothing of it can finish. */
const stop = async () => {
  const p = proc;
  proc = undefined;
  if (!p?.pid) return;
  const gone = new Promise((r) => p.once("exit", r));
  process.kill(-p.pid, "SIGKILL");
  await gone;
  // its children hold the port and the data until they are gone too
  for (let there = true; there; await new Promise((r) => setTimeout(r, 50)))
    try {
      process.kill(-p.pid, 0);
    } catch {
      there = false;
    }
};

/** A runtime method through the edge, as `user`. */
async function call(user: string, method: string, ...args: unknown[]) {
  const login = await fetch(`${base}/auth/dev-login`, {
    method: "POST",
    body: JSON.stringify({ user }),
  });
  const { token } = (await login.json()) as { token: string };
  const res = await fetch(`${base}/api/runtime/${method}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify({ name: `${user}/big`, args }),
  });
  const body = (await res.json()) as { value?: unknown; error?: { message: string } };
  if (res.status !== 200 || body.error)
    throw new Error(body.error?.message ?? `HTTP ${res.status}`);
  return body.value;
}

beforeAll(async () => {
  const build = await rolldown({
    input: join(import.meta.dirname, "fixtures", "entry-big-files.ts"),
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
    name: "big",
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
    bigFiles: wantsBigFiles(catalog),
    // the source is on this machine
    network: ["public", "private", "local"],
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
  for (const owner of ["alice", "bob"])
    await call(owner, "create", { id: `${owner}/big`, owner, application: bigFilesApp.id });
}, 120_000);
afterAll(async () => {
  await stop();
  rmSync(dir, { recursive: true, force: true });
});

bigFilesChecks(() => ({
  run: (user, fragment, op, ...args) => call(user, "run", doing(fragment).id, { op, args }),
  restart: async () => {
    await stop();
    await start();
  },
}));
