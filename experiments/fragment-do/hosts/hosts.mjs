// PROTOTYPE (statewalker/statewalker-root#974): the three hosts, behind one interface, so the
// scenario and the limits run unchanged on each:
//
//   workerd   dist/worker.js under `workerd serve` (core.host.workerd's workerdConfig)
//   cellb     the same Worker on CellB on Node (the devkit's cellb-server over a wrangler.json)
//   browser   CellB's browser host in headless Chromium: dist/web/worker.js (bundleWorkerForBrowser)
//             in the page's Dedicated Worker; every request through the page
//
//   const host = await openHost("workerd"); await host.start(); await host.request(path, method, body)
//   host.memory(): the PSS of the host's processes, in bytes (workerd; node; every Chromium process)
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join, resolve } from "node:path";
import { hex } from "@statewalker/core.access";
import { workerdConfig } from "@statewalker/core.host.workerd";
import { generateKeypair } from "@statewalker/webrun-biscuit";

const require = createRequire(import.meta.url);
const root = resolve(import.meta.dirname, "..");
const dist = join(root, "dist");

export const OBJECTS = [
  ["RUNTIME", "AppRuntimeDO"],
  ["FRAGMENT", "FragmentDO"],
  ["PROFILE", "ProfileDO"],
  ["STORE", "Store"],
  ["PROBE", "Probe"],
];

const wrangler = (main, vars) => ({
  name: "fragment-do",
  main,
  compatibility_date: "2026-11-01",
  vars,
  durable_objects: { bindings: OBJECTS.map(([name, class_name]) => ({ name, class_name })) },
  migrations: [{ tag: "v1", new_sqlite_classes: OBJECTS.map(([, c]) => c) }],
  worker_loaders: [{ binding: "LOADER" }],
});

// ---- memory: the PSS of a process and its descendants (Linux /proc) ----------------------------

const children = () => {
  const out = new Map();
  for (const p of readdirSync("/proc")) {
    if (!/^\d+$/.test(p)) continue;
    try {
      const stat = readFileSync(`/proc/${p}/stat`, "utf8");
      const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
      if (!out.has(ppid)) out.set(ppid, []);
      out.get(ppid).push(Number(p));
    } catch {}
  }
  return out;
};
const pss = (pid) => {
  try {
    const m = readFileSync(`/proc/${pid}/smaps_rollup`, "utf8").match(/^Pss:\s+(\d+) kB/m);
    return m ? Number(m[1]) * 1024 : 0;
  } catch {
    return 0;
  }
};
/** PSS of `pid` and its descendants; `self: false` leaves `pid` itself out. */
export function treeMemory(pid, self = true) {
  const kids = children();
  let total = self ? pss(pid) : 0;
  const walk = (p) => {
    for (const c of kids.get(p) ?? []) {
      total += pss(c);
      walk(c);
    }
  };
  walk(pid);
  return total;
}

// ---- the hosts ---------------------------------------------------------------------------------

const waitUp = async (probe, what) => {
  for (let i = 0; i < 300; i++) {
    try {
      await probe();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error(`${what} did not start`);
};

function processHost(kind, port) {
  const dir = join(root, ".data", kind);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "data"), { recursive: true });
  const keys = generateKeypair();
  const vars = {
    AUTH_PUBLIC_KEY: hex(keys.publicKey),
    AUTH_SECRET_KEY: hex(keys.secretKey),
    AUTH_DEV: "1",
    DEBUG_API: "1",
  };
  let command;
  if (kind === "workerd") {
    const { capnp, args, disks } = workerdConfig({
      name: "fragment-do",
      modules: [{ name: "worker.js", esModule: "worker.js" }],
      compatibilityDate: "2026-11-01",
      address: `127.0.0.1:${port}`,
      data: join(dir, "data"),
      durableObjects: OBJECTS.map(([binding, className]) => ({ binding, className })),
      vars,
      loader: true,
    });
    for (const d of disks) mkdirSync(d, { recursive: true });
    writeFileSync(join(dir, "worker.js"), readFileSync(join(dist, "worker.js")));
    writeFileSync(join(dir, "config.capnp"), capnp);
    command = [require("workerd").default, args(join(dir, "config.capnp")), {}];
  } else {
    writeFileSync(
      join(dir, "wrangler.json"),
      JSON.stringify(wrangler(join(dist, "worker.js"), vars)),
    );
    const server = resolve(root, "../../packages/devkit.app-shell.node/dist/hosts/cellb-server.js");
    command = [
      process.execPath,
      [server, dir, join(dir, "data"), String(port)],
      { CELLB_ASYNC_HOOKS_OK: "1" },
    ];
  }
  let proc;
  let exited = null;
  const base = `http://127.0.0.1:${port}`;
  const host = {
    kind,
    async start() {
      exited = null;
      const [bin, args, env] = command;
      proc = spawn(bin, args, {
        stdio: ["ignore", "ignore", "pipe"],
        env: { ...process.env, ...env },
      });
      host.stderr = "";
      proc.stderr.on("data", (d) => {
        host.stderr = (host.stderr + d).slice(-20000);
      });
      proc.once("exit", (code, signal) => {
        exited = { code, signal };
      });
      await waitUp(() => fetch(`${base}/`), kind);
    },
    async stop() {
      if (!proc || exited) return;
      const gone = new Promise((r) => proc.once("exit", r));
      proc.kill("SIGTERM");
      await gone;
    },
    alive: () => !exited,
    exited: () => exited,
    /** Ends the host at once (the runner's memory cap). */
    kill: async () => {
      if (proc && !exited) proc.kill("SIGKILL");
    },
    async request(path, method = "GET", body) {
      const res = await fetch(`${base}${path}`, {
        method,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      return { status: res.status, text: await res.text() };
    },
    memory: () => (proc && !exited ? treeMemory(proc.pid) : 0),
  };
  return host;
}

const MIME = {
  ".js": "text/javascript",
  ".html": "text/html",
  ".json": "application/json",
  ".wasm": "application/wasm",
};

function browserHost(port) {
  const web = join(dist, "web");
  writeFileSync(
    join(web, "wrangler.json"),
    JSON.stringify(wrangler("worker.js", { DEBUG_API: "1" })),
  );
  let server;
  let browser;
  let context;
  let page;
  const origin = `http://127.0.0.1:${port}`;
  const host = {
    kind: "browser",
    stderr: "",
    async start() {
      if (!server) {
        server = createServer((req, res) => {
          const file = join(web, new URL(req.url, origin).pathname.replace(/^\/$/, "/index.html"));
          if (!file.startsWith(web) || !existsSync(file)) return res.writeHead(404).end();
          res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
          res.end(readFileSync(file));
        });
        await new Promise((r) => server.listen(port, "127.0.0.1", r));
        const { chromium } = await import("playwright-core");
        const executablePath =
          process.env.CHROME ??
          (existsSync("/opt/pw-browsers/chromium") ? findChromium("/opt/pw-browsers") : undefined);
        browser = await chromium.launch(executablePath ? { executablePath } : {});
        context = await browser.newContext();
      }
      page = await context.newPage();
      page.on("pageerror", (e) => {
        host.stderr = `${host.stderr}page error: ${e.message}\n`.slice(-20000);
      });
      page.on("console", (m) => {
        if (m.type() === "error") host.stderr = `${host.stderr}${m.text()}\n`.slice(-20000);
      });
      page.on("crash", () => {
        host.crashed = true;
      });
      host.crashed = false;
      await page.goto(`${origin}/`);
      await page.evaluate(() => window.host.booted);
    },
    /** A restart closes the tab (its Dedicated Worker and its pool go); OPFS stays. */
    async stop() {
      if (page) await page.close().catch(() => {});
      page = undefined;
    },
    async close() {
      await host.stop();
      await browser?.close();
      await new Promise((r) => server?.close(r) ?? r());
      server = undefined;
    },
    alive: () => !!page && !host.crashed && !host.killed,
    /** Ends Chromium at once (the runner's memory cap). */
    kill: async () => {
      host.killed = true;
      // every Chromium process: the runner's descendants
      const kids = children();
      const walk = (p) => (kids.get(p) ?? []).flatMap((c) => [c, ...walk(c)]);
      for (const pid of walk(process.pid)) {
        try {
          process.kill(pid, "SIGKILL");
        } catch {}
      }
    },
    exited: () =>
      host.crashed ? { signal: "page crashed" } : host.killed ? { signal: "killed" } : null,
    request: (path, method = "GET", body) =>
      page.evaluate(
        ([p, m, b]) => window.host.request(p, m, b),
        [path, method, body !== undefined ? JSON.stringify(body) : undefined],
      ),
    /** Every Chromium process (the runner's descendants but itself). */
    memory: () => treeMemory(process.pid, false),
    /** The page's own JS heap (performance.memory): the main thread only, not its workers. */
    pageHeap: () => page?.evaluate(() => performance.memory?.usedJSHeapSize ?? null),
  };
  return host;
}

function findChromium(base) {
  for (const d of readdirSync(base).filter((d) => /^chromium-\d+$/.test(d))) {
    for (const p of ["chrome-linux64/chrome", "chrome-linux/chrome"])
      if (existsSync(join(base, d, p))) return join(base, d, p);
  }
  return undefined;
}

const PORTS = { workerd: 8811, cellb: 8812, browser: 8813 };

/** The host `kind` with an empty data folder (or a fresh browser context). */
export function openHost(kind) {
  if (kind === "browser") return browserHost(PORTS.browser);
  if (kind === "workerd" || kind === "cellb") return processHost(kind, PORTS[kind]);
  throw new Error(`unknown host "${kind}" (workerd, cellb, browser)`);
}

/** A JSON client over a host: `api.admin(path, body)`, `api.run(runtime, method, ...args)`. */
export function client(host) {
  const json = async (res) => {
    let body;
    try {
      body = JSON.parse(res.text);
    } catch {
      throw new Error(`HTTP ${res.status}: ${res.text.slice(0, 300)}`);
    }
    if (res.status !== 200 || body?.error)
      throw new Error(String(body?.error ?? `HTTP ${res.status}`).slice(0, 2000));
    return body;
  };
  let token;
  return {
    async login() {
      token = (await json(await host.request("/auth/dev-login", "POST", { user: "alice" }))).token;
    },
    admin: async (path, body, method = body === undefined ? "GET" : "POST") =>
      json(await host.request(path, method, body)),
    /** A runtime method over the JSON API (`/api/runtime/<method>`), as the page calls it. */
    async runtime(name, method, ...args) {
      return (
        await json(
          await host.request(`/api/runtime/${method}?token=${encodeURIComponent(token)}`, "POST", {
            name,
            args,
          }),
        )
      ).value;
    },
  };
}
