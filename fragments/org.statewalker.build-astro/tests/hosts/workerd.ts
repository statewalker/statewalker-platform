// A test application as a Worker on workerd (statewalker/statewalker-platform#344's host tests):
// `entry` bundled by Rolldown as the platform's builds do (one module, packages resolved as a
// browser does), served by `workerd serve` with Durable Objects on disk, and driven over HTTP
// through the edge as on any host. `restart` stops the process and starts another over the same
// disk: every object sleeps. `wasm` are other modules of the Worker (a WASM module); `loader`
// binds a Worker Loader as LOADER (statewalker-platform#413); `workflows`, the catalog's
// (`catalogWorkflows`), run by workerd's engine.

import { type ChildProcess, spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { type WorkflowDeclaration, workerdConfig } from "@statewalker/core.host.workerd";
import { hex } from "@statewalker/core.sdk/access/tokens";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { rolldown } from "rolldown";

const require = createRequire(import.meta.url);

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

export interface Workerd {
  base: string;
  /** The gateway's keys the Worker holds (hex): what nothing it loads may see. */
  keys: string[];
  login(user: string): Promise<string>;
  call<T>(
    token: string,
    runtime: string,
    method: string,
    ...args: unknown[]
  ): Promise<{ status: number; value?: T; error?: string }>;
  restart(): Promise<void>;
  stop(): Promise<void>;
}

export async function startWorkerd(
  entry: string,
  name: string,
  wasm: Record<string, string> = {},
  { loader = false, workflows = [] }: { loader?: boolean; workflows?: WorkflowDeclaration[] } = {},
): Promise<Workerd> {
  const dir = mkdtempSync(join(tmpdir(), `${name}-workerd-`));
  const build = await rolldown({
    input: entry,
    platform: "browser",
    external: ["cloudflare:workers", ...Object.keys(wasm)],
    resolve: {
      conditionNames: ["source", "workerd", "worker", "browser", "import", "module", "default"],
    },
    logLevel: "silent",
  });
  await build.write({ file: join(dir, "worker.js"), format: "esm", inlineDynamicImports: true });
  await build.close();
  for (const file of Object.values(wasm)) copyFileSync(file, join(dir, basename(file)));
  const keys = generateKeypair();
  const port = await freePort();
  // the platform's config of an app runtime's Worker: its Durable Objects on disk, its Worker
  // Loader, and the catalog's Workflows on workerd's engine (the builds' jobs,
  // statewalker/statewalker-root#882); the network trusts the browser's CAs (npm's registry)
  const network = ["public", "private", "local"];
  const config = workerdConfig({
    name,
    modules: [
      { name: "worker.js", esModule: "worker.js" },
      ...Object.entries(wasm).map(([spec, file]) => ({ name: spec, wasm: basename(file) })),
    ],
    compatibilityDate: "2026-11-01",
    address: `127.0.0.1:${port}`,
    data: join(dir, "data"),
    vars: {
      AUTH_PUBLIC_KEY: hex(keys.publicKey),
      AUTH_SECRET_KEY: hex(keys.secretKey),
      AUTH_DEV: "1",
    },
    network,
    loader,
    workflows,
  });
  const allow = `allow = [${network.map((n) => JSON.stringify(n)).join(", ")}]`;
  if (!config.capnp.includes(allow)) throw new Error("workerdConfig's network changed");
  const capnp = config.capnp.replace(allow, `${allow}, tlsOptions = (trustBrowserCas = true)`);
  for (const disk of config.disks) mkdirSync(disk, { recursive: true });
  writeFileSync(join(dir, "config.capnp"), capnp);
  const base = `http://127.0.0.1:${port}`;
  let proc: ChildProcess | undefined;
  const up = async () => {
    proc = spawn(require.resolve("workerd/bin/workerd"), config.args(join(dir, "config.capnp")), {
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
    // that was its launcher: workerd itself may still drain a request in flight (a Build a restart
    // cuts off). It closes its port first and holds its databases a second or two more, so the
    // next one waits for the process group to be gone (statewalker-platform#229)
    for (let i = 0; i < 100; i++) {
      try {
        process.kill(-p.pid, i === 50 ? "SIGKILL" : 0);
      } catch {
        return; // gone
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("workerd did not stop");
  };
  await up();
  return {
    base,
    keys: [hex(keys.publicKey), hex(keys.secretKey)],
    async login(user) {
      const res = await fetch(`${base}/auth/dev-login`, {
        method: "POST",
        body: JSON.stringify({ user }),
      });
      return ((await res.json()) as { token: string }).token;
    },
    async call<T>(token: string, runtime: string, method: string, ...args: unknown[]) {
      const res = await fetch(`${base}/runtimes/${runtime}/api/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: runtime, args }),
      });
      const body = (await res.json()) as {
        value?: T;
        error?: { code: string; message: string; data?: unknown };
      };
      // the envelope's message (statewalker/statewalker-root#1006)
      return { status: res.status, value: body.value, error: body.error?.message };
    },
    async restart() {
      await stop();
      await up();
    },
    stop,
  };
}
