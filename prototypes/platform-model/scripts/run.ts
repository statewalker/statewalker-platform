// PROTOTYPE: runs scripts/scenario.ts on one host: `node scripts/run.ts node|workerd|cellb|browser`.
//   node     the cells in this process (src/hosts/local-host.ts); sleep = drop every live cell
//   workerd  `workerd serve` with a generated config.capnp over src/hosts/worker.ts bundled by
//            Rolldown (scripts/build.ts); only the `sqlite` files backend; sleep = process
//            restart; storage on disk in data/workerd
//   cellb    @statewalker/cellb's loadProject over wrangler.jsonc, in this process; sleep =
//            close the project and load it again over the same data directory (data/cellb)
//   browser  CellB in a Dedicated Worker of a headless Chromium page (web/, built into web/build);
//            the scenario's calls go through the page; sleep = reload the page; then the page's
//            UI is driven by clicks (open a note, edit, save, new note), in two tabs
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
import { catalog } from "../apps/catalog.ts";
import { FileContent } from "../fragments/files/api.ts";
import { type Kind, localHost } from "../src/hosts/local-host.ts";
import { type Port, socketPort } from "../src/views/runtime-views.ts";
import { Subscriber } from "../src/views/subscriber.ts";
import { buildWeb, buildWorkerd, root } from "./build.ts";
import { type Api, type Mounted, minimalPdf, scenario } from "./scenario.ts";

const host = process.argv[2] ?? "node";

// biome-ignore lint/suspicious/noExplicitAny: the page's window and JSON replies
type Json = any;

type Fetcher = (request: Request) => Promise<Response>;

const viaFetch =
  (fetcher: Fetcher): Api =>
  async (kind, name, method, ...args) => {
    const res = await fetcher(
      new Request(`http://local/api/${kind}/${method}`, {
        method: "POST",
        body: JSON.stringify({ name, args }),
      }),
    );
    const body = (await res.json()) as { value?: unknown; error?: string };
    if (body.error) throw new Error(body.error);
    return body.value ?? undefined;
  };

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
  await import("../src/hosts/node-backends.ts");
  const h = localHost(catalog);
  // JSON round trip, as over HTTP: undefined becomes null
  const api: Api = async (kind, name, method, ...args) =>
    JSON.parse(JSON.stringify((await h.api(kind, name, method, ...args)) ?? null)) ?? undefined;
  await scenario({
    api,
    connect: async (name) => h.connect(name),
    restart: async () => h.sleep(),
    mounts: [nodeMount(`${root}data/node-folder`)],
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
  services = [ (name = "app", worker = .app), (name = "disk", disk = (path = "${data}", writable = true)) ],
  sockets = [ (name = "http", address = "127.0.0.1:8799", http = (), service = "app") ],
);
const app :Workerd.Worker = (
  modules = [ ${modules.join(",\n    ")} ],
  compatibilityDate = "2026-11-01",
  durableObjectNamespaces = [ ${ns.map((c) => `(className = "${c}", uniqueKey = "pm-${c}", enableSql = true)`).join(", ")} ],
  durableObjectStorage = (localDisk = "disk"),
  bindings = [ (name = "RUNTIME", durableObjectNamespace = "AppRuntimeDO"),
               (name = "FRAGMENT", durableObjectNamespace = "FragmentDO"),
               (name = "PROFILE", durableObjectNamespace = "ProfileDO") ],
);
`,
  );
  const bin = createRequire(import.meta.url).resolve("workerd/bin/workerd");
  let proc: ChildProcess | undefined;
  const start = async () => {
    proc = spawn(bin, ["serve", `${root}workerd/config.capnp`], {
      stdio: ["ignore", "inherit", "inherit"],
    });
    for (let i = 0; i < 100; i++) {
      try {
        await fetch("http://127.0.0.1:8799/");
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    throw new Error("workerd did not start");
  };
  const stop = () =>
    new Promise((r) => {
      proc?.once("exit", r);
      proc?.kill("SIGTERM");
    });
  await start();
  try {
    const api = viaFetch((req) =>
      fetch(req.url.replace("http://local", "http://127.0.0.1:8799"), req),
    );
    const restart = async () => {
      for (const ws of sockets.splice(0)) ws.close();
      await stop();
      await start();
    };
    const sockets: WebSocket[] = []; // closed before a restart: workerd waits for them to drain
    const connect = (name: string) =>
      new Promise<Port>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:8799/ws/runtime/${encodeURIComponent(name)}`);
        sockets.push(ws);
        ws.onopen = () => resolve(socketPort(ws));
        ws.onerror = () => reject(new Error("no WebSocket to workerd"));
      });
    await scenario({ api, connect, restart });
    for (const ws of sockets.splice(0)) ws.close();
  } finally {
    await stop();
  }
}

async function runCellb() {
  const { loadProject } = await import("@statewalker/cellb/node");
  const data = `${root}data/cellb`;
  rmSync(data, { recursive: true, force: true });
  mkdirSync(data, { recursive: true });
  const mounts = [nodeMount(`${root}data/cellb-folder`)];
  let project = await loadProject(root, { data });
  const sockets: { close(): void }[] = []; // open sockets keep the process alive
  if (project.unsupported.length) console.log("cellb unsupported:", project.unsupported);
  try {
    const api = viaFetch((req) => project.fetch(req));
    // The upgrade as CellB answers it in process: the 101's webSocket is the client end.
    const connect = async (name: string) => {
      const res = (await project.fetch(
        new Request(`http://local/ws/runtime/${encodeURIComponent(name)}`, {
          headers: { Upgrade: "websocket" },
        }),
      )) as Response & { webSocket?: WebSocket & { accept(): void } };
      if (!res.webSocket) throw new Error(`no WebSocket: ${res.status}`);
      res.webSocket.accept();
      sockets.push(res.webSocket);
      return socketPort(res.webSocket);
    };
    await scenario({
      api,
      connect,
      mounts,
      restart: async () => {
        for (const ws of sockets.splice(0)) ws.close();
        await project.close();
        project = await loadProject(root, { data });
      },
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

const TYPES: Record<string, string> = {
  html: "text/html",
  js: "text/javascript",
  wasm: "application/wasm",
  json: "application/json",
  css: "text/css",
  png: "image/png",
};

/** The page's files, and /api answered by `handler` (a Request => Response), if any. */
async function servePage(port: number, handler?: Fetcher): Promise<Server> {
  const { createServer } = await import("node:http");
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    if (url.pathname.startsWith("/api/") && handler) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const response = await handler(
        new Request(url, { method: req.method, body: Buffer.concat(chunks) }),
      );
      res.writeHead(response.status, { "content-type": "application/json" });
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    const file = `${root}web${url.pathname === "/" ? "/index.html" : url.pathname}`;
    try {
      const body = readFileSync(file);
      res.writeHead(200, {
        "content-type": TYPES[file.split(".").pop() ?? ""] ?? "application/octet-stream",
      });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  return server;
}

async function runBrowser() {
  await buildWeb();
  const server = await servePage(8798);
  const { chromium } = await import("playwright-core");
  // Playwright's own Chromium if installed, else the machine's Chrome (CHROME=/path overrides)
  const browser = await chromium
    .launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {})
    .catch(() => chromium.launch({ channel: "chrome" }));
  const page = await (await browser.newContext()).newPage();
  page.on("pageerror", (e) => console.log("page error:", e.message));
  const open = async (query: string) => {
    await page.goto(`http://127.0.0.1:8798/?host=browser&${query}`);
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
    const connect = async (name: string): Promise<Port> => {
      const id = (await page.evaluate((n) => (window as Json).pm.connect(n), name)) as number;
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
    await scenario({ api, connect, mounts, restart: () => open("boot=none") });

    console.log("\n14. The page, driven by clicks, and an agent on the same runtime");
    await open("runtime=carol/notes");
    const agent = new Subscriber("agent", await connect("carol/notes"));
    const panel = (surfaceId: string) => page.locator(`[data-panel="${surfaceId}"]`);
    const tree = panel("explorer");
    const tab = (title: string) => page.locator(".dv-tab", { hasText: title });
    await tree.getByRole("button", { name: "readme.md" }).click();
    const README = "editor:resource://notes/readme.md";
    await agent.until(() => agent.model(README)?.text);
    await tab("readme.md").waitFor();
    console.log("   the page opened readme.md (a DockView tab); the agent sees:", agent.surfaces());
    const editor = panel(README).locator("textarea");
    await editor.fill("# Clicked\n\n## Saved from the page\n");
    await agent.until(() => agent.model(README).text.startsWith("# Clicked"));
    console.log("   the page typed; the agent sees the draft");
    await panel(README).getByRole("button", { name: "Save" }).click();
    await panel(README).getByText("Saved resource://notes/readme.md").waitFor();
    await agent.until(() => agent.model(README).outline?.length === 2);
    const outline = agent.model(README).outline.map((h: Json) => h.text);
    console.log("   outline after Save:", JSON.stringify(outline));
    if (outline.join("|") !== "Clicked|Saved from the page") throw new Error(`outline: ${outline}`);
    await agent.write(README, "/text", "# From the agent\n");
    await page.waitForFunction(
      (id) =>
        document.querySelector<HTMLTextAreaElement>(`[data-panel="${id}"] textarea`)?.value ===
        "# From the agent\n",
      README,
    );
    console.log("   the agent typed; the page's editor shows it");
    await page.getByLabel("Name or target path").fill("ideas.md");
    await tree.getByRole("button", { name: "New file" }).click();
    await tree.getByRole("button", { name: "ideas.md" }).waitFor();
    await tab("ideas.md").waitFor();
    console.log("   New file: ideas.md listed and opened in a panel of its own");
    await page.screenshot({ path: `${root}data/browser.png` });
    await page.setViewportSize({ width: 390, height: 800 });
    await page.getByRole("button", { name: "Files", exact: true }).click();
    await tree.getByRole("button", { name: "readme.md" }).waitFor();
    await page.screenshot({ path: `${root}data/browser-phone.png` });
    await page.setViewportSize({ width: 1280, height: 800 });
    console.log("   phone width: no docking, one view at a time (data/browser-phone.png)");

    console.log(
      "\n15. A PDF opens in the PDF fragment's viewer (EmbedPDF, loaded by its client half)",
    );
    await page.evaluate(
      ([pdf, content]) =>
        (window as Json).pm.call(
          "runtime",
          "carol/notes",
          "call",
          "resource://notes/paper.pdf",
          content,
          "write",
          [pdf],
        ),
      [minimalPdf("Hello from a PDF"), FileContent.id],
    );
    await tree.getByRole("button", { name: "paper.pdf" }).click();
    const viewer = panel("editor:resource://notes/paper.pdf").locator(".pdf-viewer");
    await viewer.waitFor();
    // EmbedPDF draws pages as images inside its (open) shadow root; Playwright's locators pierce it
    await viewer.locator("img").first().waitFor({ timeout: 30000 });
    console.log("   pages drawn:", await viewer.locator("img").count());
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${root}data/browser-pdf.png` });

    console.log("\n16. The explorer in several states (data/explorer-*.png)");
    const seed = (uri: string, base64: string) =>
      page.evaluate(
        ([u, b, c]) =>
          (window as Json).pm.call("runtime", "carol/notes", "call", u, c, "writeBase64", [b]),
        [uri, base64, FileContent.id],
      );
    const b64 = (text: string) => Buffer.from(text).toString("base64");
    await seed(
      "resource://notes/docs/plan.md",
      b64("# Plan\n\n## Explorer\n\n## Editors\n\n### Markdown\n"),
    );
    await seed("resource://notes/docs/specs/api.md", b64("# API\n\n## Views\n\n## Commands\n"));
    await seed(
      "resource://notes/docs/todo.txt",
      b64("tree, selection, rename, move, copy, delete"),
    );
    await seed("resource://notes/images/gradient.png", makePng(240, 160).toString("base64"));
    const shot = async (name: string) => {
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${root}data/explorer-${name}.png` });
      console.log(`   data/explorer-${name}.png`);
    };
    const row = (name: string) => tree.getByRole("button", { name, exact: false }).first();
    // Each expansion inserts rows: wait for them before the next click, or it lands on a row
    // that moved.
    await row("docs").click();
    await row("specs").waitFor();
    await row("specs").click();
    await row("api.md").waitFor();
    await row("plan.md").click();
    await panel("editor:resource://notes/docs/plan.md").locator("textarea").waitFor();
    await shot("1-tree-and-markdown");
    // The notes app has no image fragment (a PNG would open as text): install it, live.
    await page.evaluate(() =>
      (window as Json).pm.call("runtime", "carol/notes", "install", "org.example.image"),
    );
    await row("images").click();
    await row("gradient.png").waitFor();
    await row("gradient.png").click();
    await panel("editor:resource://notes/images/gradient.png").locator("img").waitFor();
    await shot("2-image-viewer");
    await row("todo.txt").click();
    await page.getByLabel("Name or target path").fill("todo-renamed.txt");
    await tree.getByRole("button", { name: "Rename" }).click();
    await row("todo-renamed.txt").waitFor();
    await shot("3-renamed-properties");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Files", exact: true }).click();
    await shot("4-phone-tree");
    await row("api.md").click();
    await panel("editor:resource://notes/docs/specs/api.md").locator("textarea").waitFor();
    await shot("5-phone-editor");
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole("button", { name: "Dark mode" }).click();
    await panel("editor:resource://notes/docs/specs/api.md").locator("textarea").waitFor();
    await shot("6-dark");
    await page.setViewportSize({ width: 1280, height: 800 });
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

async function serve() {
  const kind = process.argv[3] ?? "node";
  const port = Number(process.argv[4] ?? 8080);
  await buildWeb();
  let handler: Fetcher | undefined;
  if (kind === "node") {
    await import("../src/hosts/node-backends.ts");
    const h = localHost(catalog);
    handler = async (req) => {
      const [, , kindName, method] = new URL(req.url).pathname.split("/");
      const { name, args = [] } = (await req.json()) as { name: string; args?: unknown[] };
      try {
        return Response.json({
          value: (await h.api(kindName as Kind, name, method, ...args)) ?? null,
        });
      } catch (e) {
        return Response.json({ error: String((e as Error)?.message ?? e) }, { status: 500 });
      }
    };
  } else if (kind === "cellb") {
    const { loadProject } = await import("@statewalker/cellb/node");
    mkdirSync(`${root}data/serve-cellb`, { recursive: true });
    const project = await loadProject(root, { data: `${root}data/serve-cellb` });
    handler = (req) => project.fetch(req);
  }
  await servePage(port, handler);
  console.log(`http://127.0.0.1:${port}/${kind === "browser" ? "?host=browser" : ""}`);
}

const hosts: Record<string, () => Promise<void>> = {
  node: runNode,
  workerd: runWorkerd,
  cellb: runCellb,
  browser: runBrowser,
  serve,
};
const run = hosts[host];
if (!run) throw new Error(`Unknown host "${host}": node, workerd, cellb, browser or serve`);
await run();
