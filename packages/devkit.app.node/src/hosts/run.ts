// An application's cross-host scenario on each host, and its page for a person
// (statewalker-platform#338; moved from apps/platform-model's scripts/run.ts and cellb-project.ts).
// An application's `scripts/run.ts` names its folder, catalog and builds (`HostApp`) and the part of
// the scenario that is its own; this module starts the host, gives the scenario the host's JSON
// API, connections and sleep, and stops the host.
//
//   node     the cells in this process (@statewalker/core.host.node); sleep = drop every live cell
//   workerd  `workerd serve` with a generated config.capnp over the application's Worker
//            (`buildWorkerd`); only the `sqlite` files backend; sleep = process restart; storage
//            on disk in data/workerd
//   cloudflare  `wrangler dev` (local mode) over the Cloudflare deployment `buildCloudflare`
//            generates from the catalog: the app runtime's Worker with service bindings to one
//            Worker per fragment server half (statewalker/statewalker-root#742); sleep = process
//            restart; storage in data/cloudflare
//   cellb    @statewalker/cellb's loadProject over wrangler.jsonc, in this process; sleep = close
//            the project and load it again over the same data directory (data/cellb)
//   bun      CellB on Bun: ./cellb-server.ts in a Bun process over the same Worker, reached over
//            HTTP and WebSockets; sleep = process restart; storage in data/bun
//   browser  CellB in a Dedicated Worker of a headless Chromium page (web/, built into web/build);
//            the scenario's calls go through the page (`window.pm`); sleep = reload the page; the
//            scenario is given the page too, to drive it by clicks
//
// The scenario's subscriber connections to a runtime's view hub, per host: a MessageChannel in
// process, a WebSocket to /ws/runtime/<name> on workerd, the same upgrade through CellB's
// `project.fetch` on Node, and in the browser the page's own connection, bridged to this process.

import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { createRequire } from "node:module";
import { createServer as createNetServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connectionPath, type Port, publicNameAt, socketPort } from "@statewalker/core.host";
import { arrivals } from "@statewalker/core.host/moving";
import {
  catalogObjects,
  catalogWorkflows,
  RUNTIME_DURABLE_OBJECTS,
  shippedAssets,
  wantsBigFiles,
  withWranglerBigFiles,
  withWranglerObjects,
  workerdConfig,
  wranglerWorkflows,
} from "@statewalker/core.host.workerd";
import { type Catalog, hostingOf, STYLE_NAMES } from "@statewalker/core.sdk";
import { inviteLink } from "@statewalker/core.sdk/access/sign-in";
import { hex, issueInvite } from "@statewalker/core.sdk/access/tokens";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import type { Browser, Page } from "playwright-core";
import { type BuildOptions, shippedTo } from "../build.js";
import { type ServePageOptions, servePage as serveAppPage } from "../serve-page.js";
import {
  type Api,
  devLogin,
  type Fetcher,
  fetchAt,
  type Mounted,
  nodeMount,
  type S3Target,
  s3Target,
  userOf,
  viaFetch,
} from "./kit.js";

// biome-ignore lint/suspicious/noExplicitAny: the page's window and JSON replies
type Json = any;

type ConnectionKind = Parameters<typeof connectionPath>[0];

/** The hosts a scenario runs on. */
export const HOSTS = ["node", "workerd", "cloudflare", "cellb", "bun", "browser"] as const;
export type Host = (typeof HOSTS)[number];

/** An application, as its scripts give it: its folder, its catalog and its builds. */
export interface HostApp {
  /** The application's folder (ends with "/"): web/, workerd/, wrangler.jsonc, data/. */
  root: string;
  /** Its name: the Cloudflare Workers' prefix and the Durable Objects' unique keys. */
  name: string;
  catalog: Catalog;
  buildWorkerd(options?: BuildOptions): Promise<unknown>;
  buildWeb(): Promise<unknown>;
  buildCloudflare(prefix: string, options?: BuildOptions): Promise<{ folders: string[] }>;
  /** The storage backends the application enables beside the host's own (its
   * src/hosts/backends.ts), imported before an in-process host starts. */
  backends?(): Promise<unknown>;
  /** Hosts its page server serves from a folder of their own (a fragment's session origins). */
  hosts?: ServePageOptions["hosts"];
  /** On workerd and CellB on Node, it reaches public addresses alone, as those hosts do by default;
   * else this machine and its network too (a scenario's S3 endpoint, a model). */
  publicOnly?: boolean;
}

/** The page of the browser host, for a scenario that drives it. */
export interface HostPage {
  browser: Browser;
  page: Page;
  /** Where the page is served: `http://127.0.0.1:<port>`. */
  origin: string;
  /** Loads the page with `?host=browser&debug=1&<query>` and waits until it booted. */
  open(query: string): Promise<void>;
}

/** What a scenario is given on a host. */
export interface HostRun {
  host: Host;
  /** A Durable Object's `call`, through the host's edge (or the page's, in the browser). */
  api: Api;
  /** A subscriber connection to a runtime's view hub (a WebSocket, a MessagePort), or, `storage`,
   * a page's storage connection to it, or `events`, its runtime events. As the runtime's user, or
   * as `token`'s (a session token: `edge.login`, or a `devLogin` of its own per session); rejects
   * when the runtime does not let them in. In the browser only the tab's own user connects. */
  connect(runtime: string, kind?: "runtime" | "events" | "storage", token?: string): Promise<Port>;
  /** Puts every object to sleep: the host restarts. */
  restart(): Promise<unknown>;
  /** The host's extra storages to try; their files are checked on the host's own disk. */
  mounts: Mounted[];
  /** An S3 endpoint and a bucket the scenario may write under its own prefix. */
  s3?: S3Target;
  /** The edge itself (not in the browser): its requests, and a session token per user. */
  edge?: { fetch: Fetcher; login: (user: string) => Promise<string> };
  /** The browser host's page. */
  page?: HostPage;
}

export type Scenario = (run: HostRun) => Promise<void>;

/** The public addresses of a scenario's host. */
export const SITES = "http://{name}.sites.localhost";

/** The gateway's root key pair for one run (the Worker holds it, as secret bindings), and the
 * development issuer on. */
export const authVars = (): Record<string, string> => {
  const keys = generateKeypair();
  return {
    AUTH_PUBLIC_KEY: hex(keys.publicKey),
    AUTH_SECRET_KEY: hex(keys.secretKey),
    AUTH_DEV: "1",
    PUBLIC_ORIGIN: SITES,
  };
};

/** A CellB project folder for an application's Worker: its wrangler.jsonc with `vars` added (the
 * auth key pair always), `main` the Worker `buildWorkerd` bundles for CellB
 * (workerd/worker-node.js), by its absolute path, so the folder may be anywhere (CellB reads the
 * config from the folder), and `catalog`'s Workflows (statewalker/statewalker-root#879). The key
 * pair is written once: every process that loads the folder signs and checks tokens with it. */
export function cellbProject(
  root: string,
  folder: string,
  vars: Record<string, string> = {},
  catalog?: Catalog,
) {
  mkdirSync(folder, { recursive: true });
  // the fragments' Durable Object classes, bound (statewalker/statewalker-root#940)
  const config = catalog
    ? withWranglerBigFiles(catalog, withWranglerObjects(catalog, wranglerConfig(root)))
    : wranglerConfig(root);
  writeFileSync(
    `${folder}/wrangler.json`,
    JSON.stringify({
      ...config,
      main: `${root}workerd/worker-node.js`,
      vars: { ...config.vars, ...authVars(), ...vars },
      ...(catalog && shippedTo(root, catalog).length
        ? { assets: shippedAssets(`${root}shipped`) }
        : {}),
      ...(catalog && wranglerWorkflows(catalog).length
        ? { workflows: [...(config.workflows ?? []), ...wranglerWorkflows(catalog)] }
        : {}),
    }),
  );
  return folder;
}

/** This module's CellB server (./cellb-server.ts), as a file a Bun or Node process runs. */
export const cellbServerScript = (): string =>
  fileURLToPath(
    new URL(`./cellb-server.${import.meta.url.endsWith(".ts") ? "ts" : "js"}`, import.meta.url),
  );

/** The application's wrangler.jsonc (its line comments dropped). */
const wranglerConfig = (
  root: string,
): {
  vars?: Record<string, string>;
  worker_loaders?: { binding: string; limits?: { memory_mb?: number } }[];
  durable_objects?: { bindings?: { name: string; class_name: string }[] };
  migrations?: { tag: string; new_sqlite_classes?: string[] }[];
  workflows?: { binding: string; name: string; class_name: string }[];
  r2_buckets?: { binding: string; bucket_name: string }[];
} => JSON.parse(readFileSync(`${root}wrangler.jsonc`, "utf8").replace(/^\s*\/\/.*$/gm, ""));

/** The Worker Loader the application's wrangler.jsonc binds as `LOADER`, with its memory limit. */
const workerLoader = (root: string): false | { memoryMb?: number } => {
  const bound = wranglerConfig(root).worker_loaders?.find((l) => l.binding === "LOADER");
  return bound ? { memoryMb: bound.limits?.memory_mb } : false;
};

/** `objects` and the other Durable Objects the application's wrangler.jsonc binds (its archive
 * store, `STORE`: statewalker/statewalker-root#980), as CellB and Cloudflare bind them. */
const withOwnObjects = (root: string, objects: { binding: string; className: string }[]) => [
  ...objects,
  ...(wranglerConfig(root).durable_objects?.bindings ?? [])
    .filter((b) => !objects.some((o) => o.binding === b.name))
    .map((b) => ({ binding: b.name, className: b.class_name })),
];

/** A fresh data folder of the application. */
const freshData = (root: string, name: string) => {
  const data = `${root}data/${name}`;
  rmSync(data, { recursive: true, force: true });
  mkdirSync(data, { recursive: true });
  return data;
};

/** Runs `scenario` on `host`, then stops the host. */
export async function runOnHost(app: HostApp, host: Host, scenario: Scenario): Promise<void> {
  switch (host) {
    case "node":
      return runNode(app, scenario);
    case "workerd":
      return runWorkerd(app, scenario);
    case "cloudflare":
      return runCloudflare(app, scenario);
    case "cellb":
      return runCellb(app, scenario);
    case "bun":
      return runBun(app, scenario);
    case "browser":
      return runBrowser(app, scenario);
    default:
      throw new Error(`Unknown host "${host}": ${HOSTS.join(", ")}`);
  }
}

/** The host's own backends and the application's, for a host in this process. */
async function inProcessBackends(app: HostApp) {
  await import("@statewalker/core.host.node/backends");
  await app.backends?.();
}

async function runNode(app: HostApp, scenario: Scenario) {
  await inProcessBackends(app);
  const { localHost } = await import("@statewalker/core.host.node");
  const h = localHost(app.catalog, {
    debug: true,
    shipped: `${app.root}shipped`,
    env: { PUBLIC_ORIGIN: SITES },
  });
  const login = devLogin(h.fetch);
  try {
    await scenario({
      host: "node",
      api: viaFetch(h.fetch, login),
      connect: async (name, kind, token) =>
        h.connectWith(token ?? (await login(userOf(name))), name, kind),
      restart: async () => h.sleep(),
      mounts: [nodeMount(`${app.root}data/node-folder`)],
      s3: await s3Target("node"),
      edge: { fetch: h.fetch, login },
    });
  } finally {
    // stops the host: its connections and CellB's timers (alarms, a Workflow's wait) would keep
    // this process alive
    await h.close();
  }
}

async function runWorkerd(app: HostApp, scenario: Scenario) {
  const data = freshData(app.root, "workerd");
  // a port of its own: packages' tests run at once, each may start workerd (#545)
  const port = await freePort();
  await app.buildWorkerd({ devLogin: true });
  // the scenario inspects the Durable Objects through the debug routes
  const { command, args } = workerdServer(app, port, data, { DEBUG_API: "1", ...authVars() });
  await runServer(scenario, "workerd", port, command, args);
}

/** The command that serves the application's Worker as built with workerd on 127.0.0.1:`port`, its
 * objects in `data`, with `vars` beside its wrangler.jsonc's. */
function workerdServer(app: HostApp, port: number, data: string, vars: Record<string, string>) {
  mkdirSync(`${app.root}workerd`, { recursive: true });
  const { capnp, args, disks } = workerdConfig({
    name: app.name,
    modules: [
      { name: "worker.js", esModule: "worker.js" },
      // the WebAssembly modules the bundle imports by name (build.ts `wasmBeside`)
      ...readdirSync(`${app.root}workerd`)
        .filter((f) => f.endsWith(".wasm"))
        .map((f) => ({ name: f, wasm: f })),
    ],
    compatibilityDate: "2026-11-01",
    address: `127.0.0.1:${port}`,
    data,
    // the S3 endpoint of the tests is on this machine: the default "internet" allows public only
    ...(app.publicOnly ? {} : { network: ["public", "private", "local"] }),
    // the variables its wrangler.jsonc gives, as CellB and Cloudflare give them
    vars: { ...wranglerConfig(app.root).vars, ...vars },
    // the fragments' Workflows, on workerd's engine (statewalker/statewalker-root#879)
    // and those its wrangler.jsonc declares (the loaded fragments' one: statewalker-root#983)
    workflows: [
      ...(wranglerConfig(app.root).workflows ?? []).map((w) => ({
        binding: w.binding,
        name: w.name,
        className: w.class_name,
      })),
      ...catalogWorkflows(app.catalog),
    ],
    // the fragments' Durable Object classes, beside the runtime's own (#940, #942)
    durableObjects: withOwnObjects(app.root, [
      ...RUNTIME_DURABLE_OBJECTS,
      ...catalogObjects(app.catalog),
    ]),
    // the Worker Loader its wrangler.jsonc binds, as CellB and Cloudflare give it
    ...(shippedTo(app.root, app.catalog).length ? { shipped: `${app.root}shipped` } : {}),
    loader: workerLoader(app.root),
    bigFiles: wantsBigFiles(app.catalog),
  });
  for (const disk of disks) mkdirSync(disk, { recursive: true });
  writeFileSync(`${app.root}workerd/config.capnp`, capnp);
  // workerd is the application's dependency: resolved from its package.json
  const bin = createRequire(`${app.root}package.json`).resolve("workerd/bin/workerd");
  return { command: bin, args: args(`${app.root}workerd/config.capnp`) };
}

/** The application's Worker on workerd, in a process of its own over `data`, for `servePage`:
 * stopped with this process. */
async function workerdHost(
  app: HostApp,
  data: string,
  vars: Record<string, string>,
): Promise<{ fetch: Fetcher; connect: Connect; close(): void }> {
  mkdirSync(data, { recursive: true });
  const port = await freePort();
  const { command, args } = workerdServer(app, port, data, vars);
  // its own process group, stopped whole: `command` may be a wrapper of the server (`runServer`)
  const server = spawn(command, args, { stdio: ["ignore", "inherit", "inherit"], detached: true });
  const close = () => {
    try {
      process.kill(-(server.pid as number), "SIGTERM");
    } catch {
      // it is gone
    }
  };
  process.once("exit", close);
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => process.exit());
  const base = `http://127.0.0.1:${port}`;
  const answers = () =>
    fetch(base).then(
      () => true,
      () => false,
    );
  for (let i = 0; !(await answers()); i++) {
    if (server.exitCode !== null || i > 600) throw new Error("workerd did not start");
    await new Promise((r) => setTimeout(r, 100));
  }
  return {
    fetch: (request) => {
      const { pathname, search, hostname } = new URL(request.url);
      if (publicNameAt(vars.PUBLIC_ORIGIN, hostname) !== undefined) return fetchAt(base, request);
      return fetch(new Request(`${base}${pathname}${search}`, request));
    },
    connect: (name, kind, token) =>
      new Promise((resolve, reject) => {
        const path = connectionPath(kind as ConnectionKind, name);
        const ws = new WebSocket(`${base.replace("http", "ws")}${path}?token=${token}`);
        ws.onopen = () => resolve({ port: socketPort(ws), close: () => ws.close() });
        ws.onerror = () => reject(new Error("no WebSocket to workerd"));
      }),
    close,
  };
}

/** The ports a server gets: above 10080, the last one a browser refuses to open
 * (https://fetch.spec.whatwg.org/#port-blocking), and below those a system hands out by itself
 * (Linux from 32768, the others from 49152). */
export const SERVER_PORTS = { from: 10_081, to: 32_767 };

/** A port on 127.0.0.1 that nothing listens on now: each server a scenario starts gets its own, so
 * packages whose tests run at once never share one (statewalker/statewalker-platform#545). Never
 * one of those the system hands out: a server that asks it for ports of its own before it opens
 * this one (`wrangler dev`) could be given this very port, and answer there as something else. */
export async function freePort(): Promise<number> {
  const free = (port: number) =>
    new Promise<boolean>((resolve) => {
      const probe = createNetServer();
      probe.once("error", () => resolve(false));
      probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
    });
  const { from, to } = SERVER_PORTS;
  for (let i = 0; i < 100; i++) {
    const port = from + Math.floor(Math.random() * (to - from + 1));
    if (await free(port)) return port;
  }
  throw new Error(`No free port on 127.0.0.1 between ${from} and ${to}`);
}

/**
 * The scenario against a server in a process of its own at 127.0.0.1:`port` (workerd, `wrangler
 * dev`, CellB on Bun), with a process restart as the sleep: `command args` is spawned, the
 * scenario runs over HTTP and WebSockets, and the server is stopped.
 */
export async function runServer(
  scenario: Scenario,
  label: "workerd" | "cloudflare" | "bun",
  port: number,
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
  mounts: Mounted[] = [],
) {
  const base = `127.0.0.1:${port}`;
  let proc: ChildProcess | undefined;
  const answers = () =>
    fetch(`http://${base}/`).then(
      () => true,
      () => false,
    );
  const start = async () => {
    // An answer on the port must be our server's. Another process serving it (another package's
    // test on the same port) would answer the probe below, and the scenario would run against that
    // other application ("No application …", statewalker/statewalker-platform#545): refuse instead.
    // A restart starts here too, once `stop` saw our whole group gone.
    if (await answers()) throw new Error(`${base} is served by another process: ${label} needs it`);
    // its own process group: `workerd/bin/workerd` may be the package's Node wrapper (pnpm runs no
    // postinstall to replace it), which spawns the real server, and wrangler spawns workerd;
    // stopping the group stops them all
    const started = spawn(command, args, {
      stdio: ["ignore", "inherit", "inherit"],
      detached: true,
      env,
    });
    proc = started;
    // a server that exits before it serves (it could not bind) fails the run at once
    let exited: string | undefined;
    started.once("exit", (code, signal) => {
      exited = signal ? `signal ${signal}` : `code ${code}`;
    });
    for (let i = 0; i < 600; i++) {
      if (exited) throw new Error(`${label} exited before it served on ${base} (${exited})`);
      if (await answers()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    await stop();
    throw new Error(`${label} did not start`);
  };
  // Stops the whole group (the wrapper may have exited while the server lives on), then waits
  // until no process of the group is left: a closed port is not enough, a server still shutting
  // down holds its SQLite files, and the next start would fail on them (SQLITE_BUSY).
  const stop = async () => {
    if (!proc?.pid) return;
    const group = -proc.pid;
    const alive = () => {
      try {
        process.kill(group, 0);
        return true;
      } catch {
        return false; // ESRCH: the group is gone
      }
    };
    try {
      process.kill(group, "SIGTERM");
    } catch {
      return; // the group is gone already
    }
    for (let i = 0; i < 150; i++) {
      if (!alive()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    process.kill(group, "SIGKILL");
    for (let i = 0; i < 50; i++) {
      if (!alive()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`${label} did not stop`);
  };
  await start();
  try {
    const fetcher: Fetcher = (req) =>
      publicNameAt(SITES, new URL(req.url).hostname) !== undefined
        ? fetchAt(`http://${base}`, req)
        : fetch(req.url.replace("http://local", `http://${base}`), req);
    const login = devLogin(fetcher);
    const sockets: WebSocket[] = []; // closed before a restart: workerd waits for them to drain
    const restart = async () => {
      for (const ws of sockets.splice(0)) ws.close();
      await stop();
      await start();
    };
    const connect = async (name: string, kind = "runtime", as?: string) => {
      const token = as ?? (await login(userOf(name)));
      return new Promise<Port>((resolve, reject) => {
        const ws = new WebSocket(
          `ws://${base}${connectionPath(kind as ConnectionKind, name)}?token=${token}`,
        );
        sockets.push(ws);
        ws.onopen = () => resolve(socketPort(ws));
        ws.onerror = () => reject(new Error(`no WebSocket to ${label}`));
      });
    };
    await scenario({
      host: label,
      api: viaFetch(fetcher, login),
      connect,
      restart,
      mounts,
      s3: await s3Target(label),
      edge: { fetch: fetcher, login },
    });
    for (const ws of sockets.splice(0)) ws.close();
  } catch (e) {
    // wrangler prints a Worker's error a moment later, its stack read from the source maps: stopped at
    // once, it prints that its esbuild is gone in place of what went wrong
    await new Promise((r) => setTimeout(r, 2000));
    throw e;
  } finally {
    await stop();
  }
}

/** The nearest `node_modules/.bin/wrangler` from the application's folder up, as Node finds a
 * package: an application of apps/ has its own; a fragment's test application in a folder of its
 * tests uses the fragment's (statewalker/statewalker-root#883). */
export function wranglerBin(root: string): string {
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    const bin = join(dir, "node_modules", ".bin", "wrangler");
    if (existsSync(bin)) return bin;
    if (dirname(dir) === dir) return `${root}node_modules/.bin/wrangler`;
  }
}

/**
 * The Cloudflare deployment (statewalker/statewalker-root#742) under `wrangler dev`, in local mode:
 * the app runtime's Worker and one Worker per fragment server half, as `buildCloudflare` generates
 * them from the catalog, in one wrangler process (`-c` per Worker, the app runtime's first: it
 * serves the port, the others are reached only through its service bindings). Storage persists in
 * data/cloudflare; sleep = stopping wrangler and starting it again. Nothing is deployed and no
 * account is used.
 */
async function runCloudflare(app: HostApp, scenario: Scenario) {
  const data = freshData(app.root, "cloudflare");
  const port = await freePort(); // a port of its own, as workerd's (#545)
  const { folders } = await app.buildCloudflare(app.name, { devLogin: true });
  const bin = wranglerBin(app.root);
  const args = [
    "dev",
    ...folders.flatMap((f) => ["-c", `${f}/wrangler.json`]),
    "--local",
    "--ip",
    "127.0.0.1",
    "--port",
    String(port),
    "--inspector-port",
    "0",
    "--persist-to",
    data,
    "--show-interactive-dev-session=false",
    "--log-level",
    "warn",
    // the scenario inspects the Durable Objects through the debug routes
    ...Object.entries({ DEBUG_API: "1", ...authVars() }).flatMap(([k, v]) => [
      "--var",
      `${k}:${v}`,
    ]),
  ];
  await runServer(scenario, "cloudflare", port, bin, args, {
    ...process.env,
    WRANGLER_SEND_METRICS: "false",
    CI: process.env.CI ?? "1",
  });
}

/**
 * CellB on Bun (statewalker/statewalker-root#738): ./cellb-server.ts in a Bun process serves the
 * same Worker CellB on Node loads (workerd/worker-node.js) over HTTP and WebSockets, its objects in
 * data/bun; sleep = stopping the process and starting another over the same data. The node
 * backend's folder is written by the Bun process and checked from this one.
 */
async function runBun(app: HostApp, scenario: Scenario) {
  await app.buildWorkerd({ devLogin: true });
  const data = freshData(app.root, "bun");
  const folder = cellbProject(
    app.root,
    `${app.root}data/bun-project`,
    { DEBUG_API: "1" },
    app.catalog,
  );
  const port = await freePort(); // a port of its own, as workerd's (#545)
  await runServer(
    scenario,
    "bun",
    port,
    process.env.BUN ?? "bun",
    [cellbServerScript(), folder, data, String(port)],
    process.env,
    [nodeMount(`${app.root}data/bun-folder`)],
  );
}

/** The upgrade as CellB answers it in process: the 101's webSocket is the client end. */
export async function cellbSocket(fetcher: Fetcher, name: string, kind: string, token: string) {
  const res = (await fetcher(
    new Request(`http://local${connectionPath(kind as ConnectionKind, name)}?token=${token}`, {
      headers: { Upgrade: "websocket" },
    }),
  )) as Response & { webSocket?: WebSocket & { accept(): void } };
  if (!res.webSocket) throw new Error(`no WebSocket: ${res.status}`);
  res.webSocket.accept();
  return res.webSocket;
}

/** The application's Worker as built, on CellB in this process over `data`, for `servePage`.
 * `privateNetwork`: it may call this machine and its network too (a model served there), not
 * public addresses only. `prepared`: the folder CellB keeps the Worker's bundle in, which it takes
 * instead of bundling again while the Worker is the same. */
export async function cellbHost(
  app: HostApp,
  folder: string,
  data: string,
  vars?: Record<string, string>,
  privateNetwork = true,
  prepared?: string,
): Promise<{ fetch: Fetcher; connect: Connect; close(): Promise<void> }> {
  const { loadProject, PRIVATE_NETWORK } = await import("@statewalker/cellb/node");
  mkdirSync(data, { recursive: true });
  // what `canTake` answers with: the free space of the disk that holds the objects
  process.env.STATEWALKER_DATA ??= data;
  const project = await loadProject(cellbProject(app.root, folder, vars, app.catalog), {
    data,
    ...(privateNetwork ? { network: PRIVATE_NETWORK } : {}),
    ...(prepared ? { prepared } : {}),
  });
  const worker: Fetcher = (req) => project.fetch(req);
  // whole applications moved to and from here, running (core.host moving.ts), where AUTH_ARRIVALS lets them
  const { cellMoving, moveLog } = await import("@statewalker/core.host.node");
  const moves = arrivals(cellMoving(project.runtime, worker), moveLog(data), {
    sites: vars ?? {},
  });
  await moves.recover();
  const fetch: Fetcher = async (req) => (await moves.answer(req)) ?? worker(req);
  return {
    fetch,
    connect: async (name, kind, token) => {
      const ws = await cellbSocket(fetch, name, kind, token);
      return { port: socketPort(ws), close: () => ws.close() };
    },
    close: async () => {
      await project.close();
    },
  };
}

async function runCellb(app: HostApp, scenario: Scenario) {
  const { loadProject, PRIVATE_NETWORK } = await import("@statewalker/cellb/node");
  await app.buildWorkerd({ devLogin: true }); // wrangler.jsonc's main: workerd/worker-node.js
  const data = freshData(app.root, "cellb");
  const mounts = [nodeMount(`${app.root}data/cellb-folder`)];
  // wrangler.jsonc with the debug routes on (DEBUG_API, for the scenario's inspection), the same
  // Worker: a project folder of its own, since CellB reads the config from the folder
  const folder = cellbProject(
    app.root,
    `${app.root}data/cellb-project`,
    { DEBUG_API: "1" },
    app.catalog,
  );
  // the tests' models and services are on this machine: the default allows public addresses only
  const options = { data, ...(app.publicOnly ? {} : { network: PRIVATE_NETWORK }) };
  let project = await loadProject(folder, options);
  const sockets: { close(): void }[] = []; // open sockets keep the process alive
  if (project.unsupported.length) console.log("cellb unsupported:", project.unsupported);
  try {
    const fetcher: Fetcher = (req) => project.fetch(req);
    const login = devLogin(fetcher);
    const connect = async (name: string, kind = "runtime", token?: string) => {
      const ws = await cellbSocket(fetcher, name, kind, token ?? (await login(userOf(name))));
      sockets.push(ws);
      return socketPort(ws);
    };
    await scenario({
      host: "cellb",
      api: viaFetch(fetcher, login),
      connect,
      mounts,
      restart: async () => {
        for (const ws of sockets.splice(0)) ws.close();
        await project.close();
        project = await loadProject(folder, options);
      },
      s3: await s3Target("cellb"),
      edge: { fetch: fetcher, login },
    });
  } finally {
    for (const ws of sockets.splice(0)) ws.close();
    await project.close();
  }
}

// ---- the page ---------------------------------------------------------------------------------

/** A runtime's end of a subscriber connection (or of a page's storage connection), and how to
 * close it. */
export type Connect = NonNullable<ServePageOptions["connect"]>;

/** The application's page (web/) on 127.0.0.1:`port`, the JSON API and connections through the
 * host's `fetch` and `connect` (none: the page's runtime is in the tab). */
export const servePage = (
  app: HostApp,
  port: number,
  fetch?: Fetcher,
  connect?: Connect,
  known?: ServePageOptions["known"],
  more: Pick<ServePageOptions, "listen" | "sessionZone" | "sites"> = {},
): Promise<Server> =>
  serveAppPage({
    root: app.root,
    port,
    hosting: hostingOf(app.catalog),
    ...(app.hosts ? { hosts: app.hosts } : {}),
    ...(fetch ? { fetch } : {}),
    ...(connect ? { connect } : {}),
    ...(known ? { known } : {}),
    ...more,
  });

/** The application's page on this process's server, its runtimes in a local host
 * (core.host.node, in memory): `api` calls a runtime's JSON API as its user. */
export async function serveLocalPage(app: HostApp, port: number) {
  const { localHost } = await import("@statewalker/core.host.node");
  const h = localHost(app.catalog, { shipped: `${app.root}shipped` });
  const server = await servePage(app, port, h.fetch, async (name, kind, token) => {
    const p = (await h.connectWith(token, name, kind)) as MessagePort;
    return { port: p, close: () => p.close() };
  });
  return { host: h, server, api: viaFetch(h.fetch), close: () => server.close() };
}

/** Chromium: the machine's Chrome if there is one, else Playwright's own (CHROME=/path overrides).
 * Playwright's headless shell closes the tab when the CellB worker writes to a picked folder, so it
 * comes second. */
export async function launchChromium(): Promise<Browser> {
  const { chromium } = await import("playwright-core");
  return process.env.CHROME
    ? chromium.launch({ executablePath: process.env.CHROME })
    : chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
}

/** Runs `run(browser)` on a Chromium, after building the page; closes it after. */
export async function withChromium<T>(app: HostApp, run: (browser: Browser) => Promise<T>) {
  await app.buildWeb();
  const browser = await launchChromium();
  try {
    return await run(browser);
  } finally {
    await browser.close();
  }
}

async function runBrowser(app: HostApp, scenario: Scenario) {
  await app.buildWeb();
  const port = await freePort(); // a port of its own, as workerd's (#545)
  const server = await servePage(app, port);
  const origin = `http://127.0.0.1:${port}`;
  const browser = await launchChromium();
  const page = await (await browser.newContext()).newPage();
  page.on("pageerror", (e) => console.log("page error:", e.message));
  /** How many times it was opened anew. */
  let pages = 0;
  const open = async (query: string) => {
    // debug=1: the tab's Worker serves the debug routes the scenario inspects through
    await page.goto(`${origin}/?host=browser&debug=1&${query}`);
    await page.evaluate(() => (window as Json).pm.booted);
  };
  try {
    await open("boot=none");
    const api: Api = (...a) => page.evaluate((a) => (window as Json).pm.call(...a), a);
    // OPFS as the browser sees it, bypassing the platform
    const readOpfs = (dir: string, path: string) =>
      page.evaluate(
        async ([dir, path]) => {
          let d = await navigator.storage.getDirectory();
          const parts = [dir, ...path.split("/")];
          for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
          return (
            await (await d.getFileHandle(parts[parts.length - 1] as string)).getFile()
          ).text();
        },
        [dir, path] as const,
      );
    // A "picked" folder: an OPFS directory handle stored as the page stores showDirectoryPicker's
    // (a headless browser cannot show the picker); the local backend opens it the same way.
    await page.evaluate(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(
        "picked-folder",
        { create: true },
      );
      await (window as Json).pm.handles.put("picked", dir);
    });
    const mounts: Mounted[] = [
      { backend: "opfs", root: "scenario", onDisk: (path) => readOpfs("pm-scenario", path) },
      { backend: "local", handle: "picked", onDisk: (path) => readOpfs("picked-folder", path) },
    ];
    // The page's connections (pm.connect), bridged: frames out by evaluate, in by pmFrame.
    const listeners = new Map<number, Set<(e: { data: unknown }) => void>>();
    await page.exposeFunction("pmFrame", (id: number, data: string) => {
      for (const l of listeners.get(id) ?? []) l({ data });
    });
    // They end with the page they were opened in: like a closed socket's, a frame sent later is lost.
    let sent = Promise.resolve();
    const reopen: typeof open = (...args) => {
      pages++;
      return open(...args);
    };
    const connect = async (name: string, kind = "runtime", token?: string): Promise<Port> => {
      if (token) throw new Error("The browser host connects as its tab's user only");
      const id = (await page.evaluate(([n, k]) => (window as Json).pm.connect(n, k), [
        name,
        kind,
      ] as const)) as number;
      listeners.set(id, new Set());
      const mine = pages;
      return {
        // one after another, so frames keep their order
        postMessage: (data) => {
          sent = sent.then(async () => {
            if (mine !== pages) return;
            try {
              await page.evaluate(([i, d]) => (window as Json).pm.send(i, d), [id, data] as const);
            } catch (e) {
              if (mine === pages) throw e;
            }
          });
        },
        addEventListener: (_, l) => listeners.get(id)?.add(l),
      } as Port;
    };
    await scenario({
      host: "browser",
      api,
      connect,
      mounts,
      restart: () => reopen("boot=none"),
      s3: await s3Target("browser"),
      page: { browser, page, origin, open: reopen },
    });
  } catch (e) {
    mkdirSync(`${app.root}data`, { recursive: true });
    await page.screenshot({ path: `${app.root}data/browser-failure.png` }).catch(() => {});
    console.log("   the page at the failure: data/browser-failure.png");
    throw e;
  } finally {
    pages++;
    await browser.close();
    server.close();
  }
}

/**
 * The application's page for a person: `kind` node (the app runtime in this process,
 * core.host.node, its objects kept in data/serve-node: a restart keeps them), cellb (CellB on Node
 * over the Worker, data/serve-cellb), workerd (the Worker on workerd, data/serve-workerd) or
 * browser (only the files: the tab runs CellB, `?host=browser`).
 */
export async function serve(app: HostApp, kind = "node", port = 8080): Promise<Server> {
  await app.buildWeb();
  let handler: Fetcher | undefined;
  let connect: Connect | undefined;
  // INVITE=<name>: people sign in as on a deployed host, and a link for <name> is printed
  const invited = process.env.INVITE;
  // what is opened to visitors, each on `<name>.sites.localhost`
  const origin = `http://{name}.sites.localhost:${port}`;
  const auth: Record<string, string> = {
    PUBLIC_ORIGIN: origin,
    ...(invited ? { ...authVars(), AUTH_DEV: "0", AUTH_INVITES: "1" } : {}),
  };
  if (kind === "node") {
    await inProcessBackends(app);
    const { localHost } = await import("@statewalker/core.host.node");
    mkdirSync(`${app.root}data`, { recursive: true });
    // no debug routes: a person's page; every object kept in data/serve-node, CellB's storage of
    // its Durable Objects (a restart keeps the profiles, so the user's mounts and settings come
    // back, and the alarms)
    const h = localHost(app.catalog, {
      data: `${app.root}data/serve-node`,
      shipped: `${app.root}shipped`,
      env: auth,
    });
    handler = h.fetch;
    connect = async (name, kind, token) => {
      const port = (await h.connectWith(token, name, kind)) as MessagePort;
      return { port, close: () => port.close() };
    };
  } else if (kind === "cellb") {
    await app.buildWorkerd({ devLogin: !invited });
    const data = `${app.root}data/serve-cellb`;
    ({ fetch: handler, connect } = await cellbHost(app, `${data}-project`, data, {
      AUTH_ARRIVALS: "1",
      ...auth,
    }));
  } else if (kind === "workerd") {
    await app.buildWorkerd({ devLogin: !invited });
    const data = `${app.root}data/serve-workerd`;
    ({ fetch: handler, connect } = await workerdHost(app, data, { ...authVars(), ...auth }));
  } else if (kind !== "browser")
    throw new Error(`Unknown page host "${kind}": node, workerd, cellb or browser`);
  const server = await servePage(app, port, handler, connect, undefined, { sites: { origin } });
  console.log(`http://127.0.0.1:${port}/${kind === "browser" ? "?host=browser" : ""}`);
  if (invited && kind !== "browser") {
    // a new link opens the name again: its person may have lost the browser that held their key
    const invite = issueInvite(auth.AUTH_SECRET_KEY as string, invited, { recover: true });
    console.log(
      `Sign in as ${invited}: ${inviteLink(`http://127.0.0.1:${port}/`, invited, invite)}`,
    );
  }
  return server;
}

/** A screenshot of an application's page: its name (the file), the page's address query (its
 * runtime, its application), and what to do on the page before it is taken. */
export interface PageShot {
  name: string;
  query?: string;
  act?(page: Page): Promise<void>;
  viewport?: { width: number; height: number };
}

/** A picture of the page in every named style, light and dark, at 1440 and at 390 px: `act` brings it to
 * what is shown (`phone`: at 390 px). The styles are set as a person sets them, so the application
 * offers them (`branding.personal.styles`); `runtime` is the page's. */
export function styleShots(
  runtime: string,
  act?: (page: Page, phone: boolean) => Promise<void>,
): PageShot[] {
  const set = (page: Page, key: string, value: string) =>
    page.evaluate(
      ([rt, key, value]) =>
        (window as Json).pm.call("runtime", rt, "run", "system.workbench/set-setting", {
          key: `system.workbench/${key}`,
          value,
          scope: "user",
        }),
      [runtime, key, value] as const,
    );
  return STYLE_NAMES.flatMap((style) =>
    ["light", "dark"].flatMap((theme) =>
      [false, true].map((phone) => ({
        name: `${style}-${theme}${phone ? "-phone" : ""}`,
        query: `runtime=${runtime}`,
        viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
        act: async (page: Page) => {
          await set(page, "style", style);
          await set(page, "theme", theme);
          await act?.(page, phone);
        },
      })),
    ),
  );
}

/**
 * Screenshots of an application's page on the browser host (CellB in the tab), at
 * deviceScaleFactor 2, into `out` (by default the application's tests/screenshots/), one PNG per
 * shot: a page per shot, booted, given a moment to draw, acted on, then taken
 * (statewalker-platform#338: each application's views, looked at in its pull request).
 */
export async function pageScreenshots(
  app: HostApp,
  shots: PageShot[],
  out = `${app.root}tests/screenshots`,
): Promise<string[]> {
  await app.buildWeb();
  mkdirSync(out, { recursive: true });
  const server = await servePage(app, 8790);
  const origin = "http://127.0.0.1:8790";
  const browser = await launchChromium();
  const files: string[] = [];
  try {
    for (const shot of shots) {
      const context = await browser.newContext({
        deviceScaleFactor: 2,
        viewport: shot.viewport ?? { width: 1280, height: 800 },
      });
      const page = await context.newPage();
      page.on("pageerror", (e) => console.log(`${shot.name}: page error:`, e.message));
      await page.goto(`${origin}/?host=browser${shot.query ? `&${shot.query}` : ""}`);
      await page.evaluate(() => (window as Json).pm.booted);
      await page.waitForTimeout(1000);
      await shot.act?.(page);
      await page.waitForTimeout(500);
      const file = `${out}/${shot.name}.png`;
      await page.screenshot({ path: file });
      files.push(file);
      console.log(`   ${file.slice(app.root.length)}`);
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  return files;
}
