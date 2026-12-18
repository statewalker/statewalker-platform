// A test application as a Worker on workerd (statewalker/statewalker-platform#344's host tests):
// `entry` bundled by Rolldown as the platform's builds do (one module, packages resolved as a
// browser does), served by `workerd serve` with Durable Objects on disk, and driven over HTTP
// through the edge as on any host. `restart` stops the process and starts another over the same
// disk: every object sleeps. `wasm` are other modules of the Worker (a WASM module); `loader`
// binds a Worker Loader as LOADER (statewalker-platform#413).

import { type ChildProcess, spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { hex } from "@statewalker/core.access";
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
  { loader = false }: { loader?: boolean } = {},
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
  mkdirSync(join(dir, "data"));
  const modules = [
    `(name = "worker.js", esModule = embed "worker.js")`,
    ...Object.entries(wasm).map(
      ([spec, file]) => `(name = "${spec}", wasm = embed "${basename(file)}")`,
    ),
  ];
  writeFileSync(
    join(dir, "config.capnp"),
    `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [ (name = "app", worker = .app), (name = "disk", disk = (path = "${join(dir, "data")}", writable = true)),
               (name = "internet", network = (allow = ["public", "private", "local"], tlsOptions = (trustBrowserCas = true))) ],
  sockets = [ (name = "http", address = "127.0.0.1:${port}", http = (), service = "app") ],
);
const app :Workerd.Worker = (
  modules = [ ${modules.join(", ")} ],
  compatibilityDate = "2026-11-01",
  durableObjectNamespaces = [ ${["AppRuntimeDO", "FragmentDO", "ProfileDO"].map((c) => `(className = "${c}", uniqueKey = "${name}-${c}", enableSql = true)`).join(", ")} ],
  durableObjectStorage = (localDisk = "disk"),
  bindings = [ (name = "RUNTIME", durableObjectNamespace = "AppRuntimeDO"),
               (name = "FRAGMENT", durableObjectNamespace = "FragmentDO"),
               (name = "PROFILE", durableObjectNamespace = "ProfileDO"),
               (name = "AUTH_PUBLIC_KEY", text = "${hex(keys.publicKey)}"),
               (name = "AUTH_SECRET_KEY", text = "${hex(keys.secretKey)}"),
               (name = "AUTH_DEV", text = "1")${
                 loader
                   ? `,
               (name = "LOADER", workerLoader = ())`
                   : ""
               } ],
);
`,
  );
  const base = `http://127.0.0.1:${port}`;
  let proc: ChildProcess | undefined;
  const up = async () => {
    proc = spawn(
      require.resolve("workerd/bin/workerd"),
      [
        "serve",
        // workerd's Worker Loader is experimental
        ...(loader ? ["--experimental"] : []),
        join(dir, "config.capnp"),
      ],
      {
        stdio: ["ignore", "ignore", "inherit"],
        detached: true,
      },
    );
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
      const body = (await res.json()) as { value?: T; error?: string };
      return { status: res.status, ...body };
    },
    async restart() {
      await stop();
      await up();
    },
    stop,
  };
}
