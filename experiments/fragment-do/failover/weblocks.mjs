// PROTOTYPE (statewalker/statewalker-root#978): Web Locks as "host down" notifications in the
// browser. A host (a tab, or a worker) holds one lock per node and one per object it owns; an
// adapter waits on them (navigator.locks.request queues behind the holder) and is granted the lock
// the moment the holder goes. Measured: how soon the waiter learns it when the host tab closes,
// crashes, or its worker is terminated, and whether one host can hold a lock per object.
//
//   node failover/weblocks.mjs
import { createServer } from "node:http";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const out = [];
const log = (s) => {
  console.log(s);
  out.push(s);
};
log(`# Web Locks as host-down notifications (${new Date().toISOString()})`);
log(`Node ${process.version}: navigator.locks is ${typeof globalThis.navigator?.locks}`);

const WORKER = `
  onmessage = async (e) => {
    const { names } = e.data;
    for (const n of names) navigator.locks.request(n, () => new Promise(() => {}));
    await navigator.locks.query();
    postMessage("held");
  };`;
const PAGE = `<!doctype html><script>
  // the host side: hold every name until the page goes
  window.hold = async (names) => {
    for (const n of names) navigator.locks.request(n, () => new Promise(() => {}));
    const q = await navigator.locks.query();
    return q.held.length;
  };
  // the adapter side: wait on each name, record when it is granted (the holder is gone)
  window.granted = {};
  window.wait = (names) => {
    for (const n of names)
      navigator.locks.request(n, () => { window.granted[n] = performance.timeOrigin + performance.now(); });
    return true;
  };
  window.count = () => Object.keys(window.granted).length;
  window.times = () => Object.values(window.granted);
  // a host in a dedicated worker of this page
  window.workerHost = async (names) => {
    const w = new Worker(URL.createObjectURL(new Blob([${JSON.stringify(WORKER)}], { type: "text/javascript" })));
    await new Promise((r) => { w.onmessage = r; w.postMessage({ names }); });
    window.hostWorker = w;
    return true;
  };
  window.killWorker = () => { window.hostWorker.terminate(); return performance.timeOrigin + performance.now(); };
</script>`;

const server = createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html" });
  res.end(PAGE);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const url = `http://127.0.0.1:${server.address().port}/`;
const pw = await import("playwright-core");
const exe = "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome";
const browser = await pw.chromium.launch(existsSync(exe) ? { executablePath: exe } : {});
const ctx = await browser.newContext();
const results = {};
try {

async function until(page, n, maxMs = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    if ((await page.evaluate(() => window.count())) >= n) return true;
    await new Promise((r) => setTimeout(r, 2));
  }
  return false;
}

async function tabCase(label, N, end) {
  const host = await ctx.newPage();
  const adapter = await ctx.newPage();
  await host.goto(url);
  await adapter.goto(url);
  const names = [`node:${label}`, ...Array.from({ length: N - 1 }, (_, i) => `obj:${label}:${i}`)];
  const held = await host.evaluate((n) => window.hold(n), names);
  await adapter.evaluate((n) => window.wait(n), names);
  await new Promise((r) => setTimeout(r, 200));
  const early = await adapter.evaluate(() => window.count());
  const t0 = Date.now();
  await end(host);
  const ok = await until(adapter, names.length);
  const times = await adapter.evaluate(() => window.times());
  const first = Math.min(...times) - t0;
  const last = Math.max(...times) - t0;
  log(`${label}: host tab held ${held} locks (${early} granted early); after ${label}: ${ok ? "all" : "NOT all"} granted to the waiting tab, first after ${Math.round(first)} ms, last after ${Math.round(last)} ms`);
  results[label] = { held, granted: ok, firstMs: Math.round(first), lastMs: Math.round(last) };
  await adapter.close();
}

await tabCase("tab closed", 1, (p) => p.close());
await tabCase("tab closed, 1000 object locks", 1000, (p) => p.close());
await tabCase("tab navigated away", 1, (p) => p.goto("about:blank"));

// a host in a worker, its adapter in the page that owns the worker
{
  const page = await ctx.newPage();
  await page.goto(url);
  const names = ["node:worker", ...Array.from({ length: 99 }, (_, i) => `obj:w:${i}`)];
  await page.evaluate((n) => window.workerHost(n), names);
  await page.evaluate((n) => window.wait(n), names);
  const t0 = await page.evaluate(() => window.killWorker());
  const ok = await until(page, names.length);
  const times = await page.evaluate(() => window.times());
  log(`worker terminated: ${ok ? "all" : "NOT all"} ${names.length} locks granted to the page, first after ${Math.round(Math.min(...times) - t0)} ms, last after ${Math.round(Math.max(...times) - t0)} ms`);
  results.worker = { granted: ok, firstMs: Math.round(Math.min(...times) - t0), lastMs: Math.round(Math.max(...times) - t0) };
}

// another origin (127.0.0.2 is not 127.0.0.1): its locks are its own
{
  const other = url.replace("127.0.0.1", "localhost");
  const a = await ctx.newPage();
  const b = await ctx.newPage();
  await a.goto(url);
  await b.goto(other);
  await a.evaluate(() => window.hold(["node:cross"]));
  await b.evaluate(() => window.wait(["node:cross"]));
  await new Promise((r) => setTimeout(r, 300));
  const grantedAtOnce = await b.evaluate(() => window.count());
  log(`another origin (${new URL(other).host}) waiting on the same name: granted at once (${grantedAtOnce}), so it sees nothing of the first origin's holder`);
  results.crossOrigin = { grantedAtOnce };
}

// A renderer crash: in headless Chromium two same-site tabs of one context share one renderer
// process, so crashing the host's crashes the waiter too (checked by pid below).
{
  const ctx = await browser.newContext();
  const host = await ctx.newPage();
  const adapter = await ctx.newPage();
  await host.goto(url);
  await adapter.goto(url);
  const pid = async (p) => (await (await ctx.newCDPSession(p)).send("SystemInfo.getProcessInfo").catch(() => null));
  const cdpH = await ctx.newCDPSession(host);
  const cdpA = await ctx.newCDPSession(adapter);
  const tH = (await cdpH.send("Target.getTargetInfo")).targetInfo;
  const tA = (await cdpA.send("Target.getTargetInfo")).targetInfo;
  await host.evaluate(() => window.hold(["node:crash"]));
  await adapter.evaluate(() => window.wait(["node:crash"]));
  await cdpH.send("Page.crash").catch(() => {});
  await new Promise((r) => setTimeout(r, 500));
  const adapterAlive = await adapter.evaluate(() => window.count()).then((n) => `alive, granted ${n}`, () => "crashed with the host");
  log(`tab crashed (Page.crash): the waiting tab ${adapterAlive} (same renderer process: ${tH.processId === undefined ? "unknown" : tH.processId === tA.processId})`);
  results.crash = { adapter: adapterAlive };
  void pid;
  void adapter.close().catch(() => {});
}
} finally {
  void browser.close().catch(() => {});
  server.close();
}
mkdirSync(join(root, "results"), { recursive: true });
writeFileSync(join(root, "results/weblocks.txt"), `${out.join("\n")}\n`);
writeFileSync(join(root, "results/weblocks.json"), `${JSON.stringify(results, null, 2)}\n`);
process.exit(0);
