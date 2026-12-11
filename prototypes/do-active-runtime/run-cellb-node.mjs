// Runs the scenario and the probes on CellB (Node, or Bun with RUNTIME=bun): a fragment host in a
// child process (cellb/node-server.mjs), hibernation on, HIBERNATE_MS idle.
// Sleep 1: idle hibernation. Sleep 2: process restart.
import { spawn, execSync } from "node:child_process";
import { writeFileSync, mkdirSync, rmSync, readFileSync } from "node:fs";
import { runScenario, runProbes, summarize } from "./scenario.mjs";
import { runBrowserClient } from "./client.mjs";

const RUNTIME = process.env.RUNTIME ?? "node";
const PORT = RUNTIME === "bun" ? 8797 : 8796;
const HIBERNATE_MS = 1000;
const DATA = `/tmp/do-active-runtime/cellb-${RUNTIME}`;
const base = `http://127.0.0.1:${PORT}`;
rmSync(DATA, { recursive: true, force: true });
mkdirSync(DATA, { recursive: true });
execSync("node build.mjs", { stdio: "inherit" });

let proc;
const logs = [];
async function start() {
  const t0 = Date.now();
  const args = RUNTIME === "bun" ? ["cellb/node-server.mjs"] : ["--experimental-async-context-frame", "cellb/node-server.mjs"];
  proc = spawn(RUNTIME, args, { env: { ...process.env, DATA, PORT: String(PORT), HIBERNATE_MS: String(HIBERNATE_MS) }, stdio: ["ignore", "pipe", "pipe"] });
  proc.stdout.on("data", (d) => logs.push(String(d)));
  proc.stderr.on("data", (d) => logs.push(String(d)));
  for (let i = 0; i < 300; i++) {
    try { await fetch(base + "/__host"); return Date.now() - t0; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error("host did not start:\n" + logs.join(""));
}
async function stop() {
  proc.kill("SIGTERM");
  await new Promise((r) => proc.once("exit", r));
}
const api = async (path, init) => {
  let res;
  try { res = await fetch(base + path, { ...init, signal: AbortSignal.timeout(8000) }); }
  catch (e) { return { error: `client: ${e.name} ${e.message}`.slice(0, 200) }; }
  const text = await res.text();
  try { return JSON.parse(text); } catch { return { error: `${res.status} ${text.slice(0, 300)}` }; }
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const idle = async (keep, ms = HIBERNATE_MS * 3) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { for (const k of keep) await api(k); await wait(HIBERNATE_MS / 4); }
};

const version = JSON.parse(readFileSync("node_modules/@statewalker/cellb/package.json", "utf8")).version;
const out = { runtime: `CellB ${version} on ${RUNTIME} ${RUNTIME === "bun" ? execSync("bun --version").toString().trim() : process.version}`, hibernateMs: HIBERNATE_MS, at: new Date().toISOString() };
out.hostStartMs = await start();
try {
  out.host = await api("/__host");
  if (!process.env.PROBES_ONLY) {
  out.idle = await runScenario({ api, label: `cb-${RUNTIME}-idle`, sleep: async () => { await wait(HIBERNATE_MS * 3); return { mode: `idle ${HIBERNATE_MS * 3} ms`, host: await api("/__host") }; } });
  console.table(summarize(out.idle.results));
  out.restart = await runScenario({ api, label: `cb-${RUNTIME}-restart`, sleep: async () => { await stop(); return { mode: "process restarted", hostStartMs: await start() }; } });
  console.table(summarize(out.restart.results));
  out.client = await runBrowserClient(base, out.restart.results[0].id);
  console.log("browser client", out.client);
  }
  out.probes = await runProbes({ api, idle, label: `cb-${RUNTIME}` });
  console.log(JSON.stringify(out.probes, null, 1));
} finally {
  await stop();
  out.logTail = logs.join("").split("\n").filter(Boolean).slice(-40);
  mkdirSync("results", { recursive: true });
  writeFileSync(`results/cellb-${RUNTIME}.json`, JSON.stringify(out, null, 1));
}
