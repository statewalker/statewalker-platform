// Runs the scenario and the probes on workerd (npm `workerd`, the version in package.json).
// Sleep 1: idle eviction (workerd shuts an object down after 10 s idle). Sleep 2: process restart.
import { spawn, execSync } from "node:child_process";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import { runScenario, runProbes, summarize } from "./scenario.mjs";
import { runBrowserClient } from "./client.mjs";

const PORT = 8790;
const DATA = process.env.DATA ?? "/tmp/do-active-runtime/workerd";
const base = `http://127.0.0.1:${PORT}`;
rmSync(DATA, { recursive: true, force: true });
execSync("node build.mjs", { stdio: "inherit" });
execSync(`node workerd/gen-config.mjs ${DATA} ${PORT}`, { stdio: "inherit", env: { ...process.env, FLAGS: process.env.FLAGS ?? "" } });

let proc;
const logs = [];
async function start() {
  proc = spawn("node_modules/@cloudflare/workerd-linux-64/bin/workerd", ["serve", "--experimental", "workerd/config.capnp"], { stdio: ["ignore", "pipe", "pipe"] });
  proc.stdout.on("data", (d) => logs.push(String(d)));
  proc.stderr.on("data", (d) => logs.push(String(d)));
  for (let i = 0; i < 100; i++) {
    try { await fetch(base); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error("workerd did not start:\n" + logs.join(""));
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
const idle = async (keep, ms = 13000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { for (const k of keep) await api(k); await wait(2500); }
};

const out = { runtime: `workerd ${execSync("npx workerd --version").toString().trim()}`, at: new Date().toISOString() };
await start();
try {
  if (!process.env.PROBES_ONLY) {
  out.idle = await runScenario({ api, label: "wd-idle", sleep: async () => { await wait(13000); return "idle 13 s (workerd evicts after 10 s)"; } });
  console.table(summarize(out.idle.results));
  out.restart = await runScenario({ api, label: "wd-restart", sleep: async () => { await stop(); await start(); return "process restarted"; } });
  console.table(summarize(out.restart.results));
  out.client = await runBrowserClient(base, out.restart.results[0].id);
  console.log("browser client", out.client);
  }
  out.probes = await runProbes({ api, idle, label: "wd" });
  console.log(JSON.stringify(out.probes, null, 1));
} finally {
  await stop();
  out.logTail = logs.join("").split("\n").filter(Boolean).slice(-40);
  mkdirSync("results", { recursive: true });
  writeFileSync("results/workerd.json", JSON.stringify(out, null, 1));
}
