// The service placement in a browser: CellB's browser fragment host (ServiceWorker, one shard
// worker, three fragments). The shard pool offers no hibernation control in 0.24.2, so the only
// sleep is a page reload (the shard worker and every instance are gone; OPFS keeps the cells).
import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import { runScenario, summarize } from "./scenario.mjs";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? "/opt/node-tools/node_modules/playwright/index.js");

execSync("node build.mjs && for p in app files markdown; do npx cellb build cellb/$p --out web/$p >/dev/null; done && node web/build-web.mjs", { stdio: "inherit", shell: "/bin/sh" });
const TYPES = { ".js": "text/javascript", ".html": "text/html", ".json": "application/json", ".wasm": "application/wasm" };
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  const file = `web${path.endsWith("/") ? path + "index.html" : path}`;
  if (!existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[file.slice(file.lastIndexOf("."))] ?? "application/octet-stream" });
  res.end(readFileSync(file));
}).listen(8799);
const browser = await chromium.launch();
const page = await browser.newPage();
const logs = [];
page.on("console", (m) => logs.push(m.text().slice(0, 300)));
page.on("pageerror", (e) => logs.push("pageerror " + e.message.slice(0, 300)));
const open = async () => {
  const t0 = Date.now();
  await page.goto("http://127.0.0.1:8799/fh/");
  const info = await Promise.race([page.evaluate(() => window.ready), new Promise((r) => setTimeout(() => r({ error: "not ready in 30 s" }), 30000))]);
  return { reloadToReadyMs: Date.now() - t0, ...info };
};
const api = (path, init) =>
  Promise.race([page.evaluate(([p, i]) => window.api(p, i), [path, init ?? {}]), new Promise((r) => setTimeout(() => r({ error: "client: timeout 8 s" }), 8000))]);
const out = { runtime: `CellB fragment host in Chromium ${browser.version()}`, at: new Date().toISOString() };
try {
  out.first = await open();
  console.log(out.first);
  out.reload = await runScenario({
    api,
    label: "cb-browser-fh",
    combos: [{ placement: "service", wiring: "eager" }, { placement: "service", wiring: "lazy" }, { placement: "stub", wiring: "eager" }],
    sleep: async () => ({ mode: "page reload", ...(await open()) }),
  });
  console.table(summarize(out.reload.results));
} finally {
  out.console = logs.slice(-30);
  console.log(out.console.join("\n"));
  await browser.close();
  server.close();
  writeFileSync("results/cellb-browser-fragment-host.json", JSON.stringify(out, null, 1));
}
