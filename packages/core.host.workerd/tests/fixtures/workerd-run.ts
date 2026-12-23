// A test application's Worker under real `workerd serve`, for the workerd tests: bundles `entry` as
// the platform's builds do (Rolldown), writes its config with `workerdConfig`, starts and stops
// workerd (a stop evicts every object), and calls the app runtime's JSON API through the edge.

import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hex } from "@statewalker/core.sdk/access/tokens";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { rolldown } from "rolldown";
import { type DurableObjectDeclaration, workerdConfig } from "../../src/index.js";
import { groupGone } from "./group-gone.js";

const require = createRequire(import.meta.url);

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

export interface WorkerdRun {
  base: string;
  /** The gateway's key, which signs invites. */
  secretKey: string;
  start(): Promise<void>;
  stop(): Promise<void>;
  /** A runtime method through the edge, as alice. */
  call(runtime: string, method: string, ...args: unknown[]): Promise<unknown>;
}

export async function workerdRun(
  name: string,
  entry: string,
  durableObjects?: DurableObjectDeclaration[],
): Promise<WorkerdRun> {
  const dir = mkdtempSync(join(tmpdir(), `${name}-workerd-`));
  const build = await rolldown({
    input: entry,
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
  const base = `http://127.0.0.1:${port}`;
  const keys = generateKeypair();
  const { capnp, args, disks } = workerdConfig({
    name,
    modules: [{ name: "worker.js", esModule: "worker.js" }],
    compatibilityDate: "2026-11-01",
    address: `127.0.0.1:${port}`,
    data: join(dir, "data"),
    ...(durableObjects ? { durableObjects } : {}),
    vars: {
      AUTH_PUBLIC_KEY: hex(keys.publicKey),
      AUTH_SECRET_KEY: hex(keys.secretKey),
      AUTH_DEV: "1",
    },
  });
  for (const disk of disks) mkdirSync(disk, { recursive: true });
  writeFileSync(join(dir, "config.capnp"), capnp);
  let proc: ChildProcess | undefined;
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
  const start = async () => {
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
  const call = async (runtime: string, method: string, ...a: unknown[]) => {
    const login = await fetch(`${base}/auth/dev-login`, {
      method: "POST",
      body: JSON.stringify({ user: "alice" }),
    });
    const { token } = (await login.json()) as { token: string };
    const res = await fetch(`${base}/api/runtime/${method}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: runtime, args: a }),
    });
    const body = (await res.json()) as {
      value?: unknown;
      error?: { code: string; message: string; data?: unknown };
    };
    if (res.status !== 200 || body.error)
      throw new Error(body.error?.message ?? `HTTP ${res.status}`);
    return body.value;
  };
  return { base, secretKey: hex(keys.secretKey), start, stop, call };
}
