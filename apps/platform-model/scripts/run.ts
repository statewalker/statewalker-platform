// PROTOTYPE: runs scripts/scenario.ts on one host:
// `node scripts/run.ts node|workerd|cloudflare|cellb|bun|browser`.
//   node     the cells in this process (@statewalker/core.host.node); sleep = drop every live cell
//   workerd  `workerd serve` with a generated config.capnp over src/hosts/entry-workerd.ts bundled by
//            Rolldown (scripts/build.ts); only the `sqlite` files backend; sleep = process
//            restart; storage on disk in data/workerd
//   cloudflare  `wrangler dev` (local mode) over the Cloudflare deployment scripts/build.ts
//            generates from the catalog: the app runtime's Worker with service bindings to one
//            Worker per fragment server half (statewalker/statewalker-root#742); sleep = process
//            restart; storage in data/cloudflare
//   cellb    @statewalker/cellb's loadProject over wrangler.jsonc, in this process; sleep =
//            close the project and load it again over the same data directory (data/cellb)
//   bun      CellB on Bun: scripts/cellb-server.ts in a Bun process over the same Worker, reached
//            over HTTP and WebSockets; sleep = process restart; storage in data/bun
//   browser  CellB in a Dedicated Worker of a headless Chromium page (web/, built into web/build);
//            the scenario's calls go through the page; sleep = reload the page; then the page's
//            UI is driven by clicks (open a note, edit, save, new note), in two tabs; and the
//            sandbox application's iframe and broker (scripts/sandbox.ts)
//
// The scenario's subscriber connections to a runtime's view hub, per host: a MessageChannel in
// process, a WebSocket to /ws/runtime/<name> on workerd, the same upgrade through CellB's
// `project.fetch` on Node, and in the browser the page's own connection, bridged to this process.
//
// `node scripts/run.ts serve <node|cellb|browser> [port]` serves the page (web/) for a person:
// node and cellb answer /api on this server; `browser` serves only files, the tab runs CellB.

import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { createRequire } from "node:module";
import { connectionPath, type Port, socketPort } from "@statewalker/core.app-runtime";

type ConnectionKind = Parameters<typeof connectionPath>[0];

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { localHost } from "@statewalker/core.host.node";
import {
  fileDoStorages,
  type ServePageOptions,
  servePage as serveAppPage,
} from "@statewalker/devkit.app-shell.node";
import { catalog } from "../apps/catalog.ts";
import { buildCloudflare, buildWeb, buildWorkerd, root } from "./build.ts";
import { authVars, cellbProject } from "./cellb-project.ts";
import { s3Target } from "./s3-target.ts";
import {
  type Api,
  devLogin,
  type Mounted,
  minimalPdf,
  scenario,
  userOf,
  viaFetch,
} from "./scenario.ts";

const host = process.argv[2] ?? "node";

// biome-ignore lint/suspicious/noExplicitAny: the page's window and JSON replies
type Json = any;

type Fetcher = (request: Request) => Promise<Response>;

/** A project in a directory of this machine (the `node` backend), checked with node:fs. */
const nodeMount = (dir: string): Mounted => {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return {
    backend: "node",
    root: dir,
    onDisk: async (path) => readFileSync(`${dir}/${path}`, "utf8"),
  };
};

async function runNode() {
  await import("@statewalker/core.host.node/backends");
  await import("../src/hosts/backends.ts"); // the app's own (S3)
  const h = localHost(catalog, { debug: true });
  const login = devLogin(h.fetch);
  const api = viaFetch(h.fetch, login);
  await scenario({
    api,
    connect: async (name, kind) => h.connectWith(await login(userOf(name)), name, kind),
    restart: async () => h.sleep(),
    mounts: [nodeMount(`${root}data/node-folder`)],
    s3: await s3Target("node"),
    edge: { fetch: h.fetch, login },
  });
  h.sleep(); // closes the connections, which would keep this process alive
}

async function runWorkerd() {
  const data = `${root}data/workerd`;
  rmSync(data, { recursive: true, force: true });
  mkdirSync(data, { recursive: true });
  await buildWorkerd();
  const modules = [`(name = "worker.js", esModule = embed "worker.js")`];
  const ns = ["AppRuntimeDO", "FragmentDO", "ProfileDO"];
  mkdirSync(`${root}workerd`, { recursive: true });
  writeFileSync(
    `${root}workerd/config.capnp`,
    `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [ (name = "app", worker = .app), (name = "disk", disk = (path = "${data}", writable = true)),
               # the S3 endpoint of the tests is on this machine: the default "internet" allows public only
               (name = "internet", network = (allow = ["public", "private", "local"])) ],
  sockets = [ (name = "http", address = "127.0.0.1:8799", http = (), service = "app") ],
);
const app :Workerd.Worker = (
  modules = [ ${modules.join(",\n    ")} ],
  compatibilityDate = "2026-11-01",
  durableObjectNamespaces = [ ${ns.map((c) => `(className = "${c}", uniqueKey = "pm-${c}", enableSql = true)`).join(", ")} ],
  durableObjectStorage = (localDisk = "disk"),
  bindings = [ (name = "RUNTIME", durableObjectNamespace = "AppRuntimeDO"),
               (name = "FRAGMENT", durableObjectNamespace = "FragmentDO"),
               (name = "PROFILE", durableObjectNamespace = "ProfileDO"),
               # the scenario inspects the Durable Objects through the debug routes
               (name = "DEBUG_API", text = "1"),
               ${Object.entries(authVars())
                 .map(([name, value]) => `(name = "${name}", text = "${value}")`)
                 .join(",\n               ")} ],
);
`,
  );
  const bin = createRequire(import.meta.url).resolve("workerd/bin/workerd");
  await runServer("workerd", 8799, bin, ["serve", `${root}workerd/config.capnp`]);
}

/**
 * The scenario against a server in a process of its own at 127.0.0.1:`port` (workerd, `wrangler
 * dev`), with a process restart as the sleep: `command args` is spawned, the scenario runs over
 * HTTP and WebSockets, and the server is stopped.
 */
async function runServer(
  label: string,
  port: number,
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
  mounts: Mounted[] = [],
) {
  const base = `127.0.0.1:${port}`;
  let proc: ChildProcess | undefined;
  const start = async () => {
    // its own process group: `workerd/bin/workerd` may be the package's Node wrapper (pnpm runs no
    // postinstall to replace it), which spawns the real server, and wrangler spawns workerd;
    // stopping the group stops them all
    proc = spawn(command, args, {
      stdio: ["ignore", "inherit", "inherit"],
      detached: true,
      env,
    });
    for (let i = 0; i < 600; i++) {
      try {
        await fetch(`http://${base}/`);
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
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
    const fetcher: Fetcher = (req) => fetch(req.url.replace("http://local", `http://${base}`), req);
    const login = devLogin(fetcher);
    const api = viaFetch(fetcher, login);
    const restart = async () => {
      for (const ws of sockets.splice(0)) ws.close();
      await stop();
      await start();
    };
    const sockets: WebSocket[] = []; // closed before a restart: workerd waits for them to drain
    const connect = async (name: string, kind = "runtime") => {
      const token = await login(userOf(name));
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
      api,
      connect,
      restart,
      mounts,
      s3: await s3Target(label),
      edge: { fetch: fetcher, login },
    });
    for (const ws of sockets.splice(0)) ws.close();
  } finally {
    await stop();
  }
}

/**
 * The Cloudflare deployment (statewalker/statewalker-root#742) under `wrangler dev`, in local mode:
 * the app runtime's Worker and one Worker per fragment server half, as scripts/build.ts
 * `buildCloudflare` generates them from the catalog, in one wrangler process (`-c` per Worker, the
 * app runtime's first: it serves the port, the others are reached only through its service
 * bindings). Storage persists in data/cloudflare; sleep = stopping wrangler and starting it again.
 * Nothing is deployed and no account is used.
 */
async function runCloudflare() {
  const data = `${root}data/cloudflare`;
  rmSync(data, { recursive: true, force: true });
  mkdirSync(data, { recursive: true });
  const { folders } = await buildCloudflare("platform-model");
  const bin = `${root}node_modules/.bin/wrangler`;
  const args = [
    "dev",
    ...folders.flatMap((f) => ["-c", `${f}/wrangler.json`]),
    "--local",
    "--ip",
    "127.0.0.1",
    "--port",
    "8798",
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
  await runServer("cloudflare", 8798, bin, args, {
    ...process.env,
    WRANGLER_SEND_METRICS: "false",
    CI: process.env.CI ?? "1",
  });
}

/**
 * CellB on Bun (statewalker/statewalker-root#738): scripts/cellb-server.ts in a Bun process serves
 * the same Worker CellB on Node loads (workerd/worker-node.js) over HTTP and WebSockets, its objects
 * in data/bun; sleep = stopping the process and starting another over the same data. The node
 * backend's folder is written by the Bun process and checked from this one.
 */
async function runBun() {
  await buildWorkerd();
  const data = `${root}data/bun`;
  rmSync(data, { recursive: true, force: true });
  mkdirSync(data, { recursive: true });
  const folder = cellbProject(`${root}data/bun-project`, { DEBUG_API: "1" });
  await runServer(
    "bun",
    8797,
    process.env.BUN ?? "bun",
    [`${root}scripts/cellb-server.ts`, folder, data, "8797"],
    process.env,
    [nodeMount(`${root}data/bun-folder`)],
  );
}

/** The upgrade as CellB answers it in process: the 101's webSocket is the client end. */
async function cellbSocket(fetcher: Fetcher, name: string, kind: string, token: string) {
  const res = (await fetcher(
    new Request(`http://local${connectionPath(kind as ConnectionKind, name)}?token=${token}`, {
      headers: { Upgrade: "websocket" },
    }),
  )) as Response & { webSocket?: WebSocket & { accept(): void } };
  if (!res.webSocket) throw new Error(`no WebSocket: ${res.status}`);
  res.webSocket.accept();
  return res.webSocket;
}

async function runCellb() {
  const { loadProject } = await import("@statewalker/cellb/node");
  await buildWorkerd(); // wrangler.jsonc's main: workerd/worker-node.js
  const data = `${root}data/cellb`;
  rmSync(data, { recursive: true, force: true });
  mkdirSync(data, { recursive: true });
  const mounts = [nodeMount(`${root}data/cellb-folder`)];
  // wrangler.jsonc with the debug routes on (DEBUG_API, for the scenario's inspection), the same
  // Worker: a project folder of its own, since CellB reads the config from the folder
  const folder = cellbProject(`${root}data/cellb-project`, { DEBUG_API: "1" });
  let project = await loadProject(folder, { data });
  const sockets: { close(): void }[] = []; // open sockets keep the process alive
  if (project.unsupported.length) console.log("cellb unsupported:", project.unsupported);
  try {
    const fetcher: Fetcher = (req) => project.fetch(req);
    const login = devLogin(fetcher);
    const api = viaFetch(fetcher, login);
    const connect = async (name: string, kind = "runtime") => {
      const ws = await cellbSocket(fetcher, name, kind, await login(userOf(name)));
      sockets.push(ws);
      return socketPort(ws);
    };
    await scenario({
      api,
      connect,
      mounts,
      restart: async () => {
        for (const ws of sockets.splice(0)) ws.close();
        await project.close();
        project = await loadProject(folder, { data });
      },
      s3: await s3Target("cellb"),
      edge: { fetch: fetcher, login },
    });
  } finally {
    for (const ws of sockets.splice(0)) ws.close();
    await project.close();
  }
}

/** A real PNG (RGB, a gradient), for the image viewer: no codec, zlib only. */
function makePng(width: number, height: number): Buffer {
  const { crc32, deflateSync } = createRequire(import.meta.url)(
    "node:zlib",
  ) as typeof import("node:zlib");
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      raw.set([(x * 255) / width, (y * 255) / height, 200], y * (width * 3 + 1) + 1 + x * 3);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---- the page ---------------------------------------------------------------------------------

/** A runtime's end of a subscriber connection (or of a page's storage connection), and how to
 * close it. */
type Connect = NonNullable<ServePageOptions["connect"]>;

/** PeerShare's session origins on the loopback, `ps-<name>.localhost`: its session shell, from
 * the build (statewalker/statewalker-platform#326). */
const PEERSHARE_SESSIONS = {
  match: /^ps-[a-z2-7]+\.localhost$/,
  root: `${root}web/build/fragments/org.statewalker.peershare/assets/shell`,
};

/** The page (web/) on 127.0.0.1:`port`, the JSON API and connections through the host's. */
const servePage = (port: number, fetch?: Fetcher, connect?: Connect): Promise<Server> =>
  serveAppPage({
    root,
    port,
    hosts: [PEERSHARE_SESSIONS],
    ...(fetch ? { fetch } : {}),
    ...(connect ? { connect } : {}),
  });

/** The sandbox application's page on this process's server, its runtime in a local host; `run`
 * runs a command of alice/sandbox as alice (scripts/sandbox.ts). */
async function serveSandbox(port: number) {
  const h = localHost(catalog);
  const server = await servePage(port, h.fetch, async (name, kind, token) => {
    const p = (await h.connectWith(token, name, kind)) as MessagePort;
    return { port: p, close: () => p.close() };
  });
  const api = viaFetch(h.fetch);
  return {
    close: () => server.close(),
    run: (command: string, args: object) => api("runtime", "alice/sandbox", "run", command, args),
  };
}

/** The PeerShare application's page on this process's server, its runtimes in a local host
 * (scripts/peershare.ts); `api` calls a runtime's JSON API as the runtime itself. */
async function servePeershare(port: number) {
  const h = localHost(catalog);
  const server = await servePage(port, h.fetch, async (name, kind, token) => {
    const p = (await h.connectWith(token, name, kind)) as MessagePort;
    return { port: p, close: () => p.close() };
  });
  const api = viaFetch(h.fetch);
  return { close: () => server.close(), api };
}

/** The PeerShare scenario alone, in Chromium (`node scripts/run.ts peershare`). */
async function runPeershare() {
  const { peershareChecks } = await import("./peershare.ts");
  await buildWeb();
  const { chromium } = await import("playwright-core");
  const browser = await (process.env.CHROME
    ? chromium.launch({ executablePath: process.env.CHROME })
    : chromium.launch({ channel: "chrome" }).catch(() => chromium.launch()));
  try {
    await peershareChecks(browser, `${root}data`, servePeershare);
    console.log("\nOK: PeerShare works");
  } finally {
    await browser.close();
  }
}

async function runBrowser() {
  const { phoneChecks } = await import("./phone.ts");
  const { sandboxChecks } = await import("./sandbox.ts");
  const { processesPageChecks } = await import("./processes.ts");
  await buildWeb();
  const server = await servePage(8798);
  const { chromium } = await import("playwright-core");
  // The machine's Chrome if there is one, else Playwright's own Chromium (CHROME=/path overrides).
  // Playwright's headless shell closes the tab when the CellB worker writes to a picked folder
  // (step 12's "local" storage), so it comes second.
  const browser = await (process.env.CHROME
    ? chromium.launch({ executablePath: process.env.CHROME })
    : chromium.launch({ channel: "chrome" }).catch(() => chromium.launch()));
  const page = await (await browser.newContext()).newPage();
  page.on("pageerror", (e) => console.log("page error:", e.message));
  const open = async (query: string) => {
    // debug=1: the tab's Worker serves the debug routes the scenario inspects through
    await page.goto(`http://127.0.0.1:8798/?host=browser&debug=1&${query}`);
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
          return (await (await d.getFileHandle(parts[parts.length - 1])).getFile()).text();
        },
        [dir, path],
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
    let sent = Promise.resolve();
    const connect = async (name: string, kind = "runtime"): Promise<Port> => {
      const id = (await page.evaluate(([n, k]) => (window as Json).pm.connect(n, k), [
        name,
        kind,
      ] as const)) as number;
      listeners.set(id, new Set());
      return {
        // one after another, so frames keep their order
        postMessage: (data) => {
          sent = sent.then(() =>
            page.evaluate(([i, d]) => (window as Json).pm.send(i, d), [id, data] as const),
          );
        },
        addEventListener: (_, l) => listeners.get(id)?.add(l),
      };
    };
    await scenario({
      api,
      connect,
      mounts,
      restart: () => open("boot=none"),
      s3: await s3Target("browser"),
    });

    console.log(
      "\n16. The files app in the page, driven by clicks, and an agent on the same runtime",
    );
    const RT = "carol/files";
    await open(`runtime=${RT}`);
    const agent = new Subscriber("agent", await connect(RT));
    const panel = (surfaceId: string) => page.locator(`[data-panel="${surfaceId}"]`);
    const tree = panel("explorer");
    const tab = (title: string) => page.locator(".dv-tab", { hasText: title });
    const row = (name: string) => tree.getByRole("treeitem", { name, exact: false }).first();
    // the editors are CodeMirror: its content element takes fill() and shows the text
    const code = (surfaceId: string) => panel(surfaceId).locator(".cm-content").first();
    const menu = async (bar: string, item: string) => {
      await page
        .getByRole("navigation", { name: "Menu bar" })
        .getByRole("button", { name: bar })
        .click();
      await page.getByRole("menuitem", { name: item }).click();
    };
    const dialog = page.getByRole("dialog");
    const shot = async (name: string) => {
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${root}data/files-${name}.png` });
      console.log(`   data/files-${name}.png`);
    };
    const call = (command: string, args: Json) =>
      page.evaluate(([c, a, r]) => (window as Json).pm.call("runtime", r, "run", c, a), [
        command,
        args,
        RT,
      ] as const);

    await row("welcome.md").click();
    const WELCOME = "editor:resource://notes/welcome.md";
    await agent.until(() => agent.model(WELCOME)?.text);
    await tab("welcome.md").waitFor();
    console.log(
      "   the page opened welcome.md (a DockView tab); the agent sees:",
      agent.surfaces(),
    );
    await code(WELCOME).fill("# Clicked\n\n## Saved from the page\n");
    await agent.until(() => agent.model(WELCOME).text.startsWith("# Clicked"));
    await panel(WELCOME).getByRole("button", { name: "Save" }).click();
    await panel(WELCOME).getByText("Saved resource://notes/welcome.md").waitFor();
    await agent.until(() => agent.model(WELCOME).outline?.[0]?.text === "Clicked");
    console.log(
      "   typed and saved in the page; the agent sees the outline:",
      JSON.stringify(agent.model(WELCOME).outline.map((h: Json) => h.text)),
    );
    await agent.write(WELCOME, "/text", "# From the agent\n");
    await page.waitForFunction(
      (id) =>
        document
          .querySelector<HTMLElement>(`[data-panel="${id}"] .cm-content`)
          ?.textContent.trim() === "# From the agent",
      WELCOME,
    );
    console.log("   the agent typed; the page's editor shows it");

    await tree.locator('[data-uri="resource://notes"]').click(); // the project's root: new entries go there
    await menu("File", "New File…");
    await dialog.getByLabel("Name").fill("ideas.md");
    await dialog.getByRole("button", { name: "OK" }).click();
    await row("ideas.md").waitFor();
    await tab("ideas.md").waitFor();
    console.log("   File > New File…, answered in the dialog: ideas.md listed and opened");
    await row("ideas.md").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Rename…" }).click();
    await dialog.getByLabel("Name").fill("plans.md");
    await page.keyboard.press("Enter");
    await row("plans.md").waitFor();
    await tab("plans.md").waitFor();
    console.log("   context menu > Rename…: plans.md, its tab followed");
    await row("plans.md").click();
    await page.locator("body").press("Delete");
    await dialog.getByText("Delete plans.md?").waitFor();
    // the agent sees the same dialog, and could answer it
    await agent.until(() => agent.model("workbench")?.dialog?.title === "Delete plans.md?");
    await shot("0-delete-dialog");
    await dialog.getByRole("button", { name: "Delete" }).click();
    await row("plans.md").waitFor({ state: "detached" });
    await tab("plans.md").waitFor({ state: "detached" });
    console.log("   the Delete key asked (the agent saw the dialog too); deleted, its tab closed");
    await row("welcome.md").click();
    await page.locator("body").press("Control+c");
    await page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Copied resource://notes/welcome.md" })
      .waitFor();
    console.log("   Ctrl+C: a notification");
    await page.screenshot({ path: `${root}data/browser.png` });
    await page.setViewportSize({ width: 390, height: 800 });
    await page.getByRole("button", { name: "Files", exact: true }).click();
    await row("welcome.md").waitFor();
    await page.screenshot({ path: `${root}data/browser-phone.png` });
    await page.setViewportSize({ width: 1280, height: 800 });
    console.log("   phone width: no docking, one view at a time (data/browser-phone.png)");

    console.log(
      "\n17. A PDF opens in the PDF fragment's viewer (EmbedPDF, loaded by its client half)",
    );
    await call("system.files/write", {
      uri: "resource://notes/paper.pdf",
      text: minimalPdf("Hello from a PDF"),
    });
    await row("paper.pdf").click();
    const viewer = panel("editor:resource://notes/paper.pdf").locator(".pdf-viewer");
    await viewer.waitFor();
    // EmbedPDF draws pages as images inside its (open) shadow root; Playwright's locators pierce it
    await viewer.locator("img").first().waitFor({ timeout: 30000 });
    console.log("   pages drawn:", await viewer.locator("img").count());
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${root}data/browser-pdf.png` });
    await tab("paper.pdf").locator(".dv-default-tab-action").click(); // close it

    console.log("\n18. The files app in several states (data/files-*.png)");
    await call("system.files/write", {
      uri: "resource://notes/docs/plan.md",
      text: "# Plan\n\n## Explorer\n\n## Editors\n\n### Markdown\n",
    });
    await call("system.files/write", {
      uri: "resource://notes/docs/specs/api.md",
      text: "# API\n\n## Views\n\n## Commands\n",
    });
    await call("system.files/write", {
      uri: "resource://notes/docs/todo.txt",
      text: "tree, selection, rename, move, copy, delete",
    });
    await call("system.files/write", {
      uri: "resource://notes/images/gradient.png",
      base64: makePng(240, 160).toString("base64"),
    });
    // Each expansion inserts rows: wait for them before the next click, or it lands on a row that moved.
    await row("docs").click();
    await row("specs").waitFor();
    await row("specs").click();
    await row("api.md").waitFor();
    await row("plan.md").click();
    await code("editor:resource://notes/docs/plan.md").waitFor();
    await shot("1-tree-and-markdown");
    await row("docs").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Open in File Panel" }).waitFor();
    await shot("2-context-menu");
    await page.keyboard.press("Escape");
    await menu("File", "New Folder…");
    await dialog.getByLabel("Name").fill("drafts");
    await shot("3-dialog");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await row("images").click();
    await row("gradient.png").waitFor();
    await row("gradient.png").click();
    await panel("editor:resource://notes/images/gradient.png").locator("img").waitFor();
    await menu("View", "File Properties");
    await panel("properties").getByText("Type: image/png").waitFor();
    await shot("4-image-and-properties");
    await row("docs").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Open in File Panel" }).click();
    const filePanel = panel("panel-1");
    await filePanel.getByRole("row", { name: /plan\.md/ }).waitFor();
    await filePanel.getByRole("row", { name: /plan\.md/ }).click();
    await filePanel.getByRole("row", { name: /todo\.txt/ }).click({ modifiers: ["Control"] });
    await filePanel.getByText("2 of 3 selected").waitFor();
    await shot("5-file-panel");
    // The settings dialog: groups, a search, the User scope; a setting set there and reset.
    await menu("View", "Settings");
    const settings = page.getByRole("dialog", { name: "Settings" });
    await settings.getByText("Confirm delete").waitFor();
    await shot("6-settings");
    await settings.getByLabel("Search settings").fill("theme");
    // the markdown preview's theme and the workbench's
    await settings.getByText("2 found").waitFor();
    await settings.getByRole("heading", { name: "Editor › Markdown" }).waitFor();
    await settings.getByRole("heading", { name: "Appearance" }).waitFor();
    if (await settings.getByRole("heading", { name: "Files › Explorer" }).count())
      throw new Error("the search kept a group without matches");
    await shot("6-settings-search");
    await settings.getByLabel("Search settings").fill("");
    await settings.getByRole("tab", { name: "User" }).click();
    const hidden = settings.locator('[data-setting="system.explorer/show-hidden"]');
    await hidden.getByRole("checkbox").click();
    await hidden.and(page.locator("[data-modified]")).waitFor();
    await shot("6-settings-user");
    await hidden.getByRole("button", { name: "Reset Show hidden files" }).click();
    await hidden.and(page.locator(":not([data-modified])")).waitFor();
    await page.keyboard.press("Escape");
    await settings.waitFor({ state: "detached" });
    // The display language from View > Display Language…: the menus, the dialogs, the page's own
    // texts and the settings follow at once. It is the user's setting (the profile), so a reload
    // keeps it; dark mode the same way. Both reset at the end, for the steps after.
    await menu("View", "Display Language…");
    await dialog.getByRole("button", { name: "Français" }).click();
    const bar = page.getByRole("navigation", { name: "Barre de menus" });
    await bar.getByRole("button", { name: "Fichier" }).click();
    await page.getByRole("menuitem", { name: "Nouveau fichier…" }).waitFor();
    await shot("6-french-menu");
    // the French sidecar's asset, served beside the page as an SVG
    const badge = await page.evaluate(() =>
      fetch("build/fragments/system.workbench.l10n/assets/fr/language.svg").then(
        async (r) => `${r.headers.get("content-type")} ${(await r.text()).includes(">FR<")}`,
      ),
    );
    if (badge !== "image/svg+xml true") throw new Error(`the French badge: ${badge}`);
    await page.keyboard.press("Escape");
    await bar.getByRole("button", { name: "Affichage" }).click();
    await page.getByRole("menuitem", { name: "Langue d'affichage…" }).waitFor();
    await shot("6-french-view-menu"); // the language item's badge: the French sidecar's asset
    await page.getByRole("menuitem", { name: "Paramètres" }).click();
    const parametres = page.getByRole("dialog", { name: "Paramètres" });
    await parametres.getByText("Confirmer la suppression").waitFor();
    await parametres.getByRole("tab", { name: "Utilisateur" }).click();
    await parametres.locator('[data-setting="system.l10n/locale"][data-modified]').waitFor();
    await shot("6-french-settings");
    await page.keyboard.press("Escape");
    await parametres.waitFor({ state: "detached" });
    await page.reload();
    await bar.getByRole("button", { name: "Affichage" }).click();
    if ((await page.evaluate(() => document.documentElement.lang)) !== "fr")
      throw new Error("the reloaded page lost the language");
    await page.getByRole("menuitem", { name: "Basculer le mode sombre" }).click();
    await page.locator("html.dark").waitFor({ state: "attached" });
    await page.reload();
    await page.locator("html.dark").waitFor({ state: "attached" });
    await bar.waitFor();
    await shot("6-french-dark");
    for (const key of ["system.l10n/locale", "system.workbench/theme"])
      await call("system.workbench/set-setting", { key, value: null, scope: "user" });
    await page.getByRole("navigation", { name: "Menu bar" }).waitFor();
    await page.locator("html:not(.dark)").waitFor({ state: "attached" });
    const s3 = await s3Target("page");
    if (s3) {
      await menu("File", "Add S3 Storage…");
      await dialog.getByLabel("Name", { exact: true }).fill("Team bucket");
      await dialog.getByLabel("Endpoint").fill(s3.endpoint);
      await dialog.getByLabel("Bucket", { exact: true }).fill(s3.bucket);
      await dialog.getByLabel("Folder in the bucket (optional)").fill(s3.prefix);
      await dialog.getByLabel("Access key ID").fill(s3.accessKeyId);
      await dialog.getByLabel("Secret access key").fill(s3.secretAccessKey);
      await shot("7-add-s3");
      await dialog.getByRole("button", { name: "Save" }).click();
      // the key goes to carol's vault: she has none yet, so the page asks for its password
      const vault = page.getByRole("dialog", { name: "Create Your Vault" });
      await vault.getByLabel("Vault password").fill("carol's password");
      await shot("7-vault");
      await vault.getByRole("button", { name: "Create" }).click();
      await page
        .locator("[data-sonner-toast]")
        .filter({ hasText: 'S3 storage "team-bucket" mounted' })
        .waitFor();
      await call("system.files/copy-to", {
        from: ["resource://notes/docs"],
        to: "resource://s3-team-bucket",
      });
      await tree.locator('[data-uri="resource://s3-team-bucket/docs"]').waitFor();
      await menu("View", "S3 Storages");
      await panel("storages").getByText("Mounted").waitFor();
      await shot("8-s3-mounted");
      if ((await s3.object(`${s3.prefix}/docs/plan.md`))?.startsWith("# Plan") !== true)
        throw new Error("the bucket has no docs/plan.md");
      console.log(
        "   an S3 bucket added from its dialog, docs/ copied into it (checked in the bucket)",
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Files", exact: true }).click();
    await shot("9-phone-tree");
    await row("api.md").click();
    await code("editor:resource://notes/docs/specs/api.md").waitFor();
    await shot("10-phone-editor");
    await page.setViewportSize({ width: 1280, height: 800 });
    await menu("View", "Toggle Dark Mode");
    await shot("11-dark");
    await menu("View", "Toggle Dark Mode");
    await page.locator("html:not(.dark)").waitFor({ state: "attached" });

    console.log("\n19. Icons, a big folder, several explorers, the editors, mount points");
    // 2000 files: the tree draws the rows on the screen and asks the runtime for a window of them
    await page.evaluate(async (r) => {
      const pm = (window as Json).pm;
      for (let i = 0; i < 2000; i += 100)
        await Promise.all(
          Array.from({ length: 100 }, (_, k) =>
            pm.call("runtime", r, "run", "system.files/write", {
              uri: `resource://notes/big/file-${String(i + k).padStart(4, "0")}.txt`,
              text: `${i + k}`,
            }),
          ),
        );
    }, RT);
    await row("big").click();
    await row("file-0000.txt").waitFor();
    const drawn = await tree.getByRole("treeitem").count();
    // the tree scrolls with its view: the nearest scrolling parent
    const scrollTree = (to: "top" | "end") =>
      tree.evaluate((el, end) => {
        let p = el as HTMLElement | null;
        while (
          p &&
          !(p.scrollHeight > p.clientHeight && getComputedStyle(p).overflowY !== "visible")
        )
          p = p.parentElement;
        if (p) p.scrollTop = end ? p.scrollHeight : 0;
      }, to === "end");
    await scrollTree("end");
    await row("file-1999.txt").waitFor();
    console.log(`   2000 files: ${drawn} rows drawn; scrolled to the end, file-1999.txt shown`);
    await shot("12-big-folder");
    await scrollTree("top");
    await row("big").click();
    await row("docs").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Open in New Explorer" }).click();
    const second = panel("explorer-1");
    await second.getByRole("treeitem", { name: "plan.md" }).waitFor();
    await tab("Explorer: docs").waitFor();
    console.log("   a second explorer, on docs/");
    await shot("13-two-explorers");
    // the Markdown editor's choice, a setting: Portable Text for the files opened from now on
    await call("system.workbench/set-setting", {
      key: "system.files/markdown-editor",
      value: "org.statewalker.portable-text/editor",
      scope: "workspace",
    });
    await call("system.files/write", {
      uri: "resource://notes/docs/rich.md",
      text: "# Rich text\n\nA paragraph with **bold** and a [link](plan.md).\n\n- one\n- two\n",
    });
    await second.getByRole("treeitem", { name: "rich.md" }).click();
    const rich = panel("editor:resource://notes/docs/rich.md");
    await rich.locator("[contenteditable]").getByText("Rich text").waitFor();
    console.log("   the rich-text editor (Portable Text) for rich.md, chosen in the settings");
    await shot("14-rich-text");
    await call("system.workbench/set-setting", {
      key: "system.files/markdown-editor",
      value: null,
      scope: "workspace",
    });
    // a storage kept by this page (its OPFS), whatever the host; listed in Settings > Mounts
    await menu("File", "Mount Browser Storage");
    await tree.locator('[data-uri="resource://browser"]').waitFor();
    await call("system.files/write", { uri: "resource://browser/hello.md", text: "# Hello\n" });
    await tree.locator('[data-uri="resource://browser/hello.md"]').waitFor();
    console.log("   Browser Storage mounted at /browser; a file written there through the page");
    await menu("View", "Settings");
    await settings.getByRole("button", { name: "Mounts" }).click();
    await settings.getByLabel("Mount point: browser").waitFor();
    await shot("15-mounts");
    await page.keyboard.press("Escape");
    await settings.waitFor({ state: "detached" });

    console.log("\n20. The toolbar's icons, Open With, an open file's tab, upload and download");
    // every toolbar icon is drawn: an asset icon is a mask whose file loads
    const tools = tree.getByRole("toolbar");
    const masks = await tools.evaluate((el) =>
      [...el.querySelectorAll<HTMLElement>("[style*=mask]")].map(
        (m) => m.style.mask.match(/url\("?([^")]+)/)?.[1] ?? "",
      ),
    );
    const loaded = await page.evaluate(
      (urls) => Promise.all(urls.map(async (u) => (await fetch(u)).headers.get("content-type"))),
      masks,
    );
    if (masks.length !== 4 || loaded.some((type) => type !== "image/svg+xml"))
      throw new Error(`toolbar icons: ${JSON.stringify({ masks, loaded })}`);
    console.log(`   the toolbar's ${masks.length} asset icons load`);
    // a file whose editor is open, clicked again: its tab comes to the front
    await row("welcome.md").click();
    await second.getByRole("treeitem", { name: "rich.md" }).click();
    await tab("rich.md").and(page.locator(".dv-active-tab")).waitFor();
    await row("welcome.md").click();
    await tab("welcome.md").and(page.locator(".dv-active-tab")).waitFor();
    console.log("   clicking an open file again shows its tab");
    // Open With: the editors by name, as a list
    await row("welcome.md").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Open With…" }).click();
    const openWith = page.getByRole("dialog", { name: "Open welcome.md with…" });
    await openWith.getByRole("button", { name: "Rich Text (Portable Text)" }).waitFor();
    await shot("16-open-with");
    await openWith.getByRole("button", { name: "Rich Text (Portable Text)" }).click();
    await panel("editor:resource://notes/welcome.md#org.statewalker.portable-text/editor")
      .locator("[contenteditable]")
      .first()
      .waitFor();
    console.log("   Open With… lists the editors by name; welcome.md opened in Rich Text");
    // upload from the toolbar (into the selection's folder) and from a folder's context menu
    const upload = async (click: () => Promise<void>, name: string) => {
      const chooser = page.waitForEvent("filechooser", { timeout: 20_000 });
      chooser.catch(() => {}); // a failed click reports first
      await click();
      await (await chooser).setFiles({
        name,
        mimeType: "text/plain",
        buffer: Buffer.from(`uploaded ${name}`),
      });
    };
    await upload(
      () => tools.getByRole("button", { name: "Upload Files…" }).click({ timeout: 10_000 }),
      "up.txt",
    );
    await row("up.txt").waitFor();
    await upload(async () => {
      await row("docs").click({ button: "right" });
      await page.getByRole("menuitem", { name: "Upload Files…" }).click();
    }, "into-docs.txt");
    await tree.locator('[data-uri="resource://notes/docs/into-docs.txt"]').waitFor();
    if (
      (await call("system.files/read", { uri: "resource://notes/docs/into-docs.txt" })).text !==
      "uploaded into-docs.txt"
    )
      throw new Error("the uploaded file's text");
    console.log("   uploaded from the toolbar (up.txt) and a folder's context menu (docs/)");
    await row("up.txt").click();
    const download = page.waitForEvent("download");
    await tools.getByRole("button", { name: "Download" }).click();
    const saved = await download;
    if (saved.suggestedFilename() !== "up.txt") throw new Error(saved.suggestedFilename());
    const { readFileSync } = await import("node:fs");
    if (readFileSync(await saved.path(), "utf8") !== "uploaded up.txt")
      throw new Error("the downloaded bytes");
    console.log("   Download saved up.txt");
    await shot("17-toolbar");

    console.log("\n21. Editors save by themselves; Properties shows a file and comes to the front");
    await row("up.txt").click();
    const UP = "editor:resource://notes/up.txt";
    await code(UP).fill("typed, never saved by hand\n");
    await page.waitForFunction(
      async ([r]) =>
        (
          await (window as Json).pm.call("runtime", r, "run", "system.files/read", {
            uri: "resource://notes/up.txt",
          })
        ).text === "typed, never saved by hand\n",
      [RT],
      { polling: 200, timeout: 10000 },
    );
    console.log("   typed in up.txt: written to the file with no Save");
    // on a phone one view shows at a time: Properties must replace the explorer on screen
    await page.setViewportSize({ width: 390, height: 800 });
    await page.getByRole("button", { name: "Files", exact: true }).click();
    await row("welcome.md").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Properties", exact: true }).click();
    await panel("properties").getByText("URI: resource://notes/welcome.md").waitFor();
    await shot("18-properties-phone");
    await page.setViewportSize({ width: 1280, height: 800 });
    console.log("   context menu > Properties: the panel shows welcome.md, in front");

    console.log(
      "\n22. The explorer by keys, F2 in place, the row's … menu, list mode and the breadcrumb",
    );
    const cursorRow = () => tree.locator('[role="treeitem"][aria-current="true"]');
    const pickedRows = () => tree.locator('[role="treeitem"][aria-selected="true"]');
    await row("welcome.md").click();
    await tree.getByRole("tree").focus();
    await page.keyboard.press("ArrowUp");
    await cursorRow().and(page.locator('[data-uri="resource://notes/up.txt"]')).waitFor();
    await page.keyboard.press("Shift+ArrowDown");
    await page.waitForFunction(
      () =>
        document.querySelectorAll('[data-panel="explorer"] [role="treeitem"][aria-selected="true"]')
          .length === 2,
    );
    console.log("   Up moves the cursor, Shift+Down selects two:", await pickedRows().count());
    await page.keyboard.press("ArrowUp"); // up.txt alone
    await page.waitForFunction(
      () =>
        document.querySelectorAll('[data-panel="explorer"] [role="treeitem"][aria-selected="true"]')
          .length === 1,
    );
    await cursorRow().and(page.locator('[data-uri="resource://notes/up.txt"]')).waitFor();
    await page.keyboard.press("F2");
    const renaming = tree.getByRole("textbox", { name: "up.txt" });
    await renaming.fill("renamed.txt");
    await renaming.press("Enter");
    await row("renamed.txt").waitFor();
    if (
      (await call("system.files/read", { uri: "resource://notes/renamed.txt" })).text !==
      "typed, never saved by hand\n"
    )
      throw new Error("the renamed file's text");
    console.log("   F2 renamed up.txt in place: renamed.txt");
    await row("renamed.txt").hover();
    await row("renamed.txt").getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Copy Path" }).waitFor();
    await shot("19-row-menu");
    await page.keyboard.press("Escape");
    console.log("   the row's … button opens its context menu");
    // the list: one folder at a time, `..` first; the breadcrumb's dropdown goes to a sibling
    await row("docs").click();
    await tree.getByRole("button", { name: "List" }).click();
    await tree.locator('[role="tree"][data-mode="list"]').waitFor();
    await row("..").waitFor();
    await row("plan.md").waitFor();
    await tree.getByRole("button", { name: "docs ▾" }).click();
    await page.getByRole("menuitem", { name: "images" }).click();
    await row("gradient.png").waitFor();
    await tree
      .getByRole("navigation")
      .getByRole("button", { name: "images", exact: true })
      .waitFor();
    await shot("20-list-mode");
    await page.keyboard.press("Escape");
    await tree.getByRole("tree").focus();
    await page.keyboard.press("Backspace"); // up: notes
    await row("welcome.md").waitFor();
    console.log("   list mode: docs, then images from the breadcrumb, Backspace back up");
    await tree.getByRole("button", { name: "Tree" }).click();
    await tree.locator('[role="tree"][data-mode="tree"]').waitFor();
    // File Properties follows the tab in front
    await tab("docs/plan.md").click();
    await panel("properties").getByText("URI: resource://notes/docs/plan.md").waitFor();
    await row("images").click(); // a folder: nothing opens, the explorer is in front
    await panel("properties").getByText("URI: resource://notes/images").waitFor();
    console.log("   File Properties follows the editor in front, then the explorer's selection");
    console.log("\n23. On phones: iPhone 14 portrait and landscape, Pixel 7, with touch (#635)");
    await phoneChecks(browser, "http://127.0.0.1:8798", `${root}data/`);
    await attachChecks(browser);
    await filesAppDataChecks(browser);
    await sandboxChecks(browser, serveSandbox);
    const { peershareChecks } = await import("./peershare.ts");
    await peershareChecks(browser, `${root}data`, servePeershare);
    await processesPageChecks(browser, "http://127.0.0.1:8798", `${root}data/`);
    console.log(
      "   screenshots: data/browser.png, data/browser-phone.png, data/browser-pdf.png\n\nOK: the page works",
    );
  } catch (e) {
    await page.screenshot({ path: `${root}data/browser-failure.png` }).catch(() => {});
    console.log("   the page at the failure: data/browser-failure.png");
    throw e;
  } finally {
    await browser.close();
    server.close();
  }
}

/** apps/files' data (statewalker-root#827): what the old files app left in a browser (its Browser
 * Storage folder in OPFS, its settings in localStorage) is carried into filesApp on the page's
 * first start at the same origin (web/files-app-data.ts), once. */
async function filesAppDataChecks(
  browser: Awaited<ReturnType<typeof import("playwright-core")["chromium"]["launch"]>>,
) {
  console.log("\n25. apps/files' data in this browser, carried into filesApp (#827)");
  const server = await servePage(8796);
  const context = await browser.newContext();
  try {
    const tab = await context.newPage();
    tab.on("pageerror", (e) => console.log("page error:", e.message));
    const url = "http://127.0.0.1:8796/?host=browser&runtime=alice/migrated";
    await tab.goto(`${url}&boot=none`);
    await tab.evaluate(async () => {
      const prefix = "org.statewalker.apps.files:";
      localStorage.setItem(
        `${prefix}settings/org.statewalker.fragment-files`,
        // system.settings' stored form, as apps/files wrote it
        JSON.stringify({
          version: 1,
          values: { showHidden: true, "editor.markdown": "portable-text" },
        }),
      );
      localStorage.setItem(`${prefix}l10n/locale`, JSON.stringify("fr"));
      const root = await navigator.storage.getDirectory();
      const old = await root.getDirectoryHandle("org.statewalker.fragment-files", { create: true });
      const notes = await old.getDirectoryHandle("notes", { create: true });
      const out = await (await notes.getFileHandle("kept.md", { create: true })).createWritable();
      await out.write("# Kept from apps/files\n");
      await out.close();
    });
    const MARK = "org.statewalker.apps.files:migrated-to/org.statewalker.app.files";
    await tab.goto(url);
    await tab.evaluate(() => (window as Json).pm.booted);
    await tab.waitForFunction((mark) => localStorage.getItem(mark), MARK, { timeout: 30_000 });
    const run = (command: string, args: object) =>
      tab.evaluate(([c, a]) => (window as Json).pm.call("runtime", "alice/migrated", "run", c, a), [
        command,
        args,
      ] as const) as Promise<Json>;
    const read = await run("system.files/read", { uri: "resource://browser/notes/kept.md" });
    if (read.text !== "# Kept from apps/files\n")
      throw new Error(`kept.md: ${JSON.stringify(read)}`);
    const { editors } = await run("system.files/editors-for", {
      uri: "resource://browser/notes/kept.md",
    });
    const def = editors.find((e: Json) => e.default)?.id;
    if (def !== "org.statewalker.portable-text/editor") throw new Error(`default editor: ${def}`);
    await tab.getByText("Fichier", { exact: true }).waitFor();
    // a second start carries nothing again
    const report = await tab.evaluate((mark) => localStorage.getItem(mark), MARK);
    await tab.reload();
    await tab.evaluate(() => (window as Json).pm.booted);
    if ((await tab.evaluate((mark) => localStorage.getItem(mark), MARK)) !== report)
      throw new Error("carried over twice");
    console.log(`   the Browser Storage's file, the Markdown editor and French carried: ${report}`);
  } finally {
    await context.close();
    server.close();
  }
}

/** Client attach (statewalker/statewalker-root#739): the notes app in two tabs of one runtime on
 * this process's server (a tab's own CellB serves only that tab). Each page attaches: its own
 * Workspace from the runtime's snapshot, with markdown's client half; a write in one tab reaches
 * the other as an event, and that tab's outline, proxied over the runtime's command, recomputes. */
async function attachChecks(
  browser: Awaited<ReturnType<typeof import("playwright-core")["chromium"]["launch"]>>,
) {
  console.log("\n24. Attach: the notes app in two tabs of one server runtime (#739)");
  const h = localHost(catalog);
  const server = await servePage(8797, h.fetch, async (name, kind, token) => {
    const port = (await h.connectWith(token, name, kind)) as MessagePort;
    return { port, close: () => port.close() };
  });
  const context = await browser.newContext();
  try {
    const url =
      "http://127.0.0.1:8797/?host=server&runtime=alice/notes&app=org.statewalker.app.notes";
    const NOTE = "resource://notes/welcome.md";
    const open = async () => {
      const tab = await context.newPage();
      tab.on("pageerror", (e) => console.log("page error:", e.message));
      await tab.goto(url);
      await tab.evaluate(() => (window as Json).pm.booted);
      return tab;
    };
    const [one, two] = [await open(), await open()];
    const outline = () =>
      two.evaluate(async (uri) => {
        const resource = (window as Json).pm.workspace.resource(uri);
        const headings = await resource.getById("org.statewalker.markdown/outline").headings();
        return headings.map((h: { text: string }) => h.text) as string[];
      }, NOTE);
    const before = await outline();
    if (!before.includes("Welcome")) throw new Error(`tab two's outline: ${before}`);
    await one.evaluate(
      ([uri]) =>
        (window as Json).pm.call("runtime", "alice/notes", "run", "system.files/write", {
          uri,
          text: "# Welcome\n\n## Written in tab one\n",
        }),
      [NOTE],
    );
    await two.waitForFunction((uri) => (window as Json).pm.changes.includes(uri), NOTE, {
      timeout: 10_000,
    });
    const after = await outline();
    if (!after.includes("Written in tab one")) throw new Error(`tab two's outline: ${after}`);
    console.log(`   tab two heard the write of tab one; its outline: ${before} -> ${after}`);
  } finally {
    await context.close();
    server.close();
  }
}

async function serve() {
  const kind = process.argv[3] ?? "node";
  const port = Number(process.argv[4] ?? 8080);
  await buildWeb();
  let handler: Fetcher | undefined;
  let connect: Connect | undefined;
  if (kind === "node") {
    await import("@statewalker/core.host.node/backends");
    await import("../src/hosts/backends.ts"); // the app's own (S3)
    // no debug routes: a person's page; every object kept in data/serve-node (a restart keeps
    // the profiles, so the user's mounts and settings come back)
    const h = localHost(catalog, { storage: fileDoStorages(`${root}data/serve-node`) });
    handler = h.fetch;
    connect = async (name, kind, token) => {
      const port = (await h.connectWith(token, name, kind)) as MessagePort;
      return { port, close: () => port.close() };
    };
  } else if (kind === "cellb") {
    const { loadProject } = await import("@statewalker/cellb/node");
    await buildWorkerd();
    mkdirSync(`${root}data/serve-cellb`, { recursive: true });
    const project = await loadProject(cellbProject(`${root}data/serve-cellb-project`), {
      data: `${root}data/serve-cellb`,
    });
    const fetcher: Fetcher = (req) => project.fetch(req);
    handler = fetcher;
    connect = async (name, kind, token) => {
      const ws = await cellbSocket(fetcher, name, kind, token);
      return { port: socketPort(ws), close: () => ws.close() };
    };
  }
  await servePage(port, handler, connect);
  console.log(`http://127.0.0.1:${port}/${kind === "browser" ? "?host=browser" : ""}`);
}

const hosts: Record<string, () => Promise<void>> = {
  node: runNode,
  workerd: runWorkerd,
  cloudflare: runCloudflare,
  cellb: runCellb,
  bun: runBun,
  browser: runBrowser,
  peershare: runPeershare,
  serve,
};
const run = hosts[host];
if (!run)
  throw new Error(
    `Unknown host "${host}": node, workerd, cloudflare, cellb, bun, browser, peershare or serve`,
  );
await run();
