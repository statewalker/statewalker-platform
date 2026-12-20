// PROTOTYPE (client halves): the page loads a fragment's client half by URL, at run time, from its
// archive; an import map resolves its bare imports to the page's own shared modules (one instance
// each). Here the shared modules are the vendor build (workerd/build-vendor.mjs) written as files.
//
//   node browser/run.mjs   (after run.sh and workerd/run.mjs, which build dist/)

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, extname, join, resolve } from "node:path";

// the machine's Playwright (require works from any directory), else the workspace's
const { chromium } = createRequire(import.meta.url)("playwright");

const dist = resolve(import.meta.dirname, "../dist");
const web = join(dist, "web");
const vendor = JSON.parse(readFileSync(join(dist, "vendor.json"), "utf8"));
const imports = {};
for (const [name, m] of Object.entries(vendor.modules)) {
  if (typeof m !== "string") continue; // the bare-specifier shims are workerd's; the map does it here
  const file = join(web, "vendor", name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, m);
}
for (const spec of vendor.shared) imports[spec] = `/vendor/${spec}.js`;
const manifest = JSON.parse(readFileSync(join(dist, "hello/fragment.json"), "utf8"));
mkdirSync(join(web, "fragments"), { recursive: true });
writeFileSync(
  join(web, "fragments", manifest.client.file),
  readFileSync(join(dist, "hello", manifest.client.file)),
);
writeFileSync(
  join(web, "index.html"),
  `<!doctype html><script type="importmap">${JSON.stringify({ imports })}</script>
<script type="module">
  import * as kernel from "@statewalker/core.kernel";
  window.kernel = kernel;
  window.loadHalf = async (url) => {
    const surfaces = [];
    const half = await import(url);
    half.activate({ surface: (s) => surfaces.push({ match: s.match, icon: s.icon, title: s.title("hello", { title: "Hello!" }) }) });
    return surfaces;
  };
  window.ready = true;
</script>`,
);
const server = createServer((req, res) => {
  const path = join(web, decodeURIComponent(new URL(req.url, "http://x").pathname));
  try {
    const body = readFileSync(path.endsWith("/") ? join(path, "index.html") : path);
    res.writeHead(200, {
      "content-type": extname(path) === ".js" ? "text/javascript" : "text/html",
    });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(8804);
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const requests = [];
  page.on("request", (r) => requests.push(new URL(r.url()).pathname));
  await page.goto("http://127.0.0.1:8804/");
  await page.waitForFunction(() => window.ready);
  const before = requests.length;
  const surfaces = await page.evaluate(
    (u) => window.loadHalf(u),
    `/fragments/${manifest.client.file}`,
  );
  console.log("hello's client half, loaded at run time:", surfaces);
  console.log("what loading it fetched:", requests.slice(before));
} finally {
  await browser.close();
  server.close();
}
