// Runs the scenario and the probes on CellB in Chromium (Playwright): the app project in a
// Dedicated Worker, cells in OPFS. Sleep 1: idle hibernation. Sleep 2: page reload (the worker and
// every instance are gone; OPFS keeps the cells). The service placement needs the browser fragment
// host (joinFragmentShards) and is not part of this single-project run.
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? "/opt/node-tools/node_modules/playwright/index.js");
import { runScenario, runProbes, summarize, COMBOS } from "./scenario.mjs";

execSync("node build.mjs && npx cellb build cellb/app --out web/app && node web/build-web.mjs", { stdio: "inherit" });
const TYPES = { ".js": "text/javascript", ".html": "text/html", ".json": "application/json", ".wasm": "application/wasm" };
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  const file = `web${path === "/" ? "/index.html" : path}`;
  if (!existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[file.slice(file.lastIndexOf("."))] ?? "application/octet-stream" });
  res.end(readFileSync(file));
}).listen(8798);

const browser = await chromium.launch();
const page = await browser.newPage();
const consoleLines = [];
page.on("console", (m) => consoleLines.push(m.text().slice(0, 300)));
page.on("pageerror", (e) => consoleLines.push("pageerror " + e.message.slice(0, 300)));
const open = async () => {
  const t0 = Date.now();
  await page.goto("http://127.0.0.1:8798/");
  const host = await page.evaluate(() => api("/__host"));
  return { reloadToReadyMs: Date.now() - t0, host };
};
const api = (path, init) =>
  Promise.race([
    page.evaluate(([p, i]) => window.api(p, i), [path, init ?? {}]),
    new Promise((r) => setTimeout(() => r({ error: "client: timeout 8 s" }), 8000)),
  ]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const idle = async (keep, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { for (const k of keep) await api(k); await wait(250); }
};

const version = JSON.parse(readFileSync("node_modules/@statewalker/cellb/package.json", "utf8")).version;
const out = { runtime: `CellB ${version} in Chromium ${browser.version()}`, hibernateMs: 1000, at: new Date().toISOString() };
const combos = COMBOS.filter((c) => c.placement !== "service");
try {
  out.first = await open();
  console.log(out.first);
  out.idle = await runScenario({ api, combos, label: "cb-browser-idle", sleep: async () => { await wait(3000); return { mode: "idle 3000 ms", host: await api("/__host") }; } });
  console.table(summarize(out.idle.results));
  out.restart = await runScenario({ api, combos, label: "cb-browser-reload", sleep: async () => ({ mode: "page reload", ...(await open()) }) });
  console.table(summarize(out.restart.results));
  // the browser client: attach to an active app runtime, read the markdown view, write it back
  const id = out.restart.results[0].id;
  await page.fill("#config", id);
  out.client = { read: (await page.evaluate(() => readView())).result.headings.map((h) => h.text) };
  await page.fill("#md", "# Edited in the browser\n\nfrom the client page");
  await page.evaluate(() => writeBack());
  out.client.readAfterWrite = (await page.evaluate(() => readView())).result.headings.map((h) => h.text);
  out.client.html = await page.innerHTML("#html");
  console.log(out.client);
  out.probes = await runProbes({ api, idle, label: "cb-browser" });
  console.log(JSON.stringify(out.probes));
} finally {
  out.console = consoleLines.slice(-30);
  await browser.close();
  server.close();
  mkdirSync("results", { recursive: true });
  writeFileSync("results/cellb-browser.json", JSON.stringify(out, null, 1));
}
