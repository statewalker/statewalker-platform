// PROTOTYPE: runs scenario.mjs on one host: `node run.mjs node|workerd|cellb`.
//   node     the cells in this process (src/local.js); sleep = drop every live cell
//   workerd  `workerd serve` with a generated config.capnp over src/worker.js bundled by esbuild
//            (one module: workerd resolves no npm packages); only the `kv` files backend;
//            sleep = process restart; storage on disk in data/workerd
//   cellb    @statewalker/cellb's loadProject over wrangler.jsonc, in this process; sleep =
//            close the project and load it again over the same data directory (data/cellb)
//   browser  CellB in a Dedicated Worker of a headless Chromium page (web/, built into web/build);
//            the scenario's calls go through the page; sleep = reload the page; then the page's
//            UI is driven by clicks (open a note, edit, save, new note)
//
// `node run.mjs serve <node|workerd|cellb|browser> [port]` serves the page (web/) for a person:
// the first three answer /api on this server; `browser` serves only files, the tab runs CellB.
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { minimalPdf, scenario } from "./scenario.mjs";

const host = process.argv[2] ?? "node";
const root = new URL(".", import.meta.url).pathname;

const viaFetch =
  (fetcher) =>
  async (kind, name, method, ...args) => {
    const res = await fetcher(
      new Request(`http://local/api/${kind}/${method}`, {
        method: "POST",
        body: JSON.stringify({ name, args }),
      }),
    );
    const body = await res.json();
    if (body.error) throw new Error(body.error);
    return body.value ?? undefined;
  };

/** A project in a directory of this machine (the `node` backend), checked with node:fs. */
const nodeMount = (dir) => {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return {
    backend: "node",
    root: dir,
    onDisk: async (path) => readFileSync(`${dir}/${path}`, "utf8"),
  };
};

async function runNode() {
  await import("./src/hosts/node.js");
  const { localHost } = await import("./src/local.js");
  const { catalog } = await import("./app/catalog.js");
  const h = localHost(catalog);
  // JSON round trip, as over HTTP: undefined becomes null
  const api = async (...a) => JSON.parse(JSON.stringify((await h.api(...a)) ?? null)) ?? undefined;
  await scenario({
    api,
    restart: async () => h.sleep(),
    mounts: [nodeMount(`${root}data/node-folder`)],
  });
}

async function runWorkerd() {
  const data = `${root}data/workerd`;
  rmSync(data, { recursive: true, force: true });
  mkdirSync(data, { recursive: true });
  const { build } = await import("esbuild");
  await build({
    entryPoints: [`${root}src/worker.js`],
    bundle: true,
    format: "esm",
    platform: "neutral",
    external: ["cloudflare:workers"],
    outfile: `${root}workerd/worker.js`,
    logLevel: "warning",
  });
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
  let proc;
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
      proc.once("exit", r);
      proc.kill("SIGTERM");
    });
  await start();
  try {
    const api = viaFetch((req) =>
      fetch(req.url.replace("http://local", "http://127.0.0.1:8799"), req),
    );
    const restart = async () => {
      await stop();
      await start();
    };
    await scenario({ api, restart });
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
  if (project.unsupported.length) console.log("cellb unsupported:", project.unsupported);
  try {
    const api = viaFetch((req) => project.fetch(req));
    await scenario({
      api,
      mounts,
      restart: async () => {
        await project.close();
        project = await loadProject(root, { data });
      },
    });
  } finally {
    await project.close();
  }
}

// ---- the page ---------------------------------------------------------------------------------

async function buildWeb() {
  const { build } = await import("esbuild");
  const { bundleWorkerForBrowser } = await import("@statewalker/cellb/node");
  const out = `${root}web/build`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const common = { bundle: true, format: "esm", platform: "browser", logLevel: "warning" };
  await build({ ...common, entryPoints: [`${root}web/app.js`], outfile: `${out}/app.js` });
  await build({
    ...common,
    entryPoints: [`${root}web/cellb-host.js`],
    outfile: `${out}/cellb-host.js`,
  });
  // The fragments' client halves (app/<client.source> -> build/fragments/<id>.js)
  const { catalog } = await import("./app/catalog.js");
  for (const f of catalog.fragments.values())
    if (f.client)
      await build({
        ...common,
        entryPoints: [`${root}app/${f.client.source}`],
        outfile: `${out}/fragments/${f.id}.js`,
      });
  // EmbedPDF as published (self-contained ES modules + PDFium wasm), for the PDF fragment
  const embedpdf = `${dirname(createRequire(import.meta.url).resolve("@embedpdf/snippet"))}`;
  mkdirSync(`${out}/vendor/embedpdf`, { recursive: true });
  for (const file of readdirSync(embedpdf).filter((f) => /\.(js|wasm)$/.test(f)))
    copyFileSync(`${embedpdf}/${file}`, `${out}/vendor/embedpdf/${file}`);
  const sqlite = dirname(createRequire(import.meta.url).resolve("@sqlite.org/sqlite-wasm"));
  copyFileSync(`${sqlite}/sqlite3.wasm`, `${out}/sqlite3.wasm`);
  writeFileSync(
    `${out}/worker.js`,
    await bundleWorkerForBrowser(`${root}src/entry-browser.js`, { nodeCompat: false }),
  );
  const wrangler = JSON.parse(
    readFileSync(`${root}wrangler.jsonc`, "utf8").replace(/^\s*\/\/.*$/gm, ""),
  );
  writeFileSync(
    `${out}/wrangler.json`,
    JSON.stringify({ ...wrangler, main: "worker.js", compatibility_flags: [] }),
  );
}

const TYPES = {
  html: "text/html",
  js: "text/javascript",
  wasm: "application/wasm",
  json: "application/json",
};

/** The page's files, and /api answered by `handler` (a Request => Response), if any. */
async function servePage(port, handler) {
  const { createServer } = await import("node:http");
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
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
        "content-type": TYPES[file.split(".").pop()] ?? "application/octet-stream",
      });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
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
  const open = async (query) => {
    await page.goto(`http://127.0.0.1:8798/?host=browser&${query}`);
    await page.evaluate(() => window.pm.booted);
  };
  try {
    await open("boot=none");
    const api = (...a) => page.evaluate((a) => window.pm.call(...a), a);
    // OPFS as the browser sees it, bypassing the platform
    const readOpfs = (dir, path) =>
      page.evaluate(
        async ([dir, path]) => {
          let d = await navigator.storage.getDirectory();
          const parts = [dir, ...path.split("/")];
          for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
          return (await (await d.getFileHandle(parts.at(-1))).getFile()).text();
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
      await window.pm.handles.put("picked", dir);
    });
    const mounts = [
      { backend: "opfs", root: "scenario", onDisk: (path) => readOpfs("pm-scenario", path) },
      { backend: "local", handle: "picked", onDisk: (path) => readOpfs("picked-folder", path) },
    ];
    await scenario({ api, mounts, restart: () => open("boot=none") });

    console.log("\n13. The page: A2UI drawn from the runtime's messages, driven by clicks");
    await open("runtime=carol/notes");
    await page.getByRole("button", { name: "readme.md" }).click();
    const editor = page.locator("#editor textarea");
    await editor.fill("# Clicked\n\n## Saved from the page\n");
    await page.getByRole("button", { name: "Save" }).click();
    await page.locator("#editor", { hasText: "Saved resource://notes/readme.md" }).waitFor();
    const outline = await page.locator('#editor [data-id="heading"]').allTextContents();
    console.log("   outline after Save:", JSON.stringify(outline));
    if (outline.join("|").trim() !== "Clicked|  Saved from the page".trim())
      throw new Error(`outline: ${outline}`);
    await page.locator("#explorer input").first().fill("resource://notes/ideas.md");
    await page.getByRole("button", { name: "Create" }).click();
    await page.locator("#explorer button", { hasText: "ideas.md" }).waitFor();
    console.log(
      "   new note listed and opened:",
      await page.locator('#editor [data-id="title"]').textContent(),
    );
    await page.screenshot({ path: `${root}data/browser.png` });

    console.log(
      "\n14. A PDF opens in the PDF fragment's viewer (EmbedPDF, loaded by its client half)",
    );
    await page.evaluate(
      (pdf) =>
        window.pm.call(
          "runtime",
          "carol/notes",
          "call",
          "resource://notes/paper.pdf",
          "files/content",
          "write",
          [pdf],
        ),
      minimalPdf("Hello from a PDF"),
    );
    await open("runtime=carol/notes"); // the explorer lists paper.pdf
    await page.getByRole("button", { name: "paper.pdf" }).click();
    await page.locator("#editor .pdf-viewer").waitFor();
    // EmbedPDF draws pages as images inside its (open) shadow root; Playwright's locators pierce it
    await page.locator("#editor .pdf-viewer img").first().waitFor({ timeout: 30000 });
    console.log("   pages drawn:", await page.locator("#editor .pdf-viewer img").count());
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${root}data/browser-pdf.png` });
    console.log("   screenshots: data/browser.png, data/browser-pdf.png\n\nOK: the page works");
  } finally {
    await browser.close();
    server.close();
  }
}

async function serve() {
  const kind = process.argv[3] ?? "node";
  const port = Number(process.argv[4] ?? 8080);
  await buildWeb();
  let handler;
  if (kind === "node") {
    await import("./src/hosts/node.js");
    const { localHost } = await import("./src/local.js");
    const { catalog } = await import("./app/catalog.js");
    const h = localHost(catalog);
    handler = async (req) => {
      const [, , kindName, method] = new URL(req.url).pathname.split("/");
      const { name, args = [] } = await req.json();
      try {
        return Response.json({ value: (await h.api(kindName, name, method, ...args)) ?? null });
      } catch (e) {
        return Response.json({ error: String(e?.message ?? e) }, { status: 500 });
      }
    };
  } else if (kind === "cellb") {
    const { loadProject } = await import("@statewalker/cellb/node");
    mkdirSync(`${root}data/serve-cellb`, { recursive: true });
    const project = await loadProject(root, { data: `${root}data/serve-cellb` });
    handler = (req) => project.fetch(req);
  } else if (kind === "workerd") {
    throw new Error(
      "serve workerd: run `node run.mjs workerd` once for its config, then `npx workerd serve workerd/config.capnp` and point the page at it",
    );
  }
  await servePage(port, handler);
  console.log(`http://127.0.0.1:${port}/${kind === "browser" ? "?host=browser" : ""}`);
}

await { node: runNode, workerd: runWorkerd, cellb: runCellb, browser: runBrowser, serve }[host]();
