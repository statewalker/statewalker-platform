// PROTOTYPE (statewalker/statewalker-root#974): the scenario, the same on every host. Each step
// asserts, then prints a line; the run ends with OK or throws at the step that failed.
//
//   node build.mjs && node scenario.mjs <workerd|cellb|browser>
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { client, openHost } from "./hosts/hosts.mjs";

const kind = process.argv[2] ?? "workerd";
const dist = join(import.meta.dirname, "dist");
const ID = "org.example.counter";
const RUNTIME = "alice/demo";
const archive = (dir) => {
  const manifest = JSON.parse(readFileSync(join(dist, dir, "fragment.json"), "utf8"));
  return { manifest, code: readFileSync(join(dist, dir, manifest.runtime.file), "utf8") };
};
const v1 = archive("counter");
const v2 = archive("counter-v2");

const host = openHost(kind);
const api = client(host);
const rt = (method, ...a) => api.runtime(RUNTIME, method, ...a);
const run = (command, args = {}) => rt("run", command, args);
const supervision = (kind, name) =>
  api.admin(`/admin/supervision?name=${encodeURIComponent(`${kind}|${name}`)}`);
const line = (s, v) => console.log(`${s}${v !== undefined ? ` ${JSON.stringify(v)}` : ""}`);
const timed = async (f) => {
  const t = performance.now();
  const v = await f();
  return [v, Math.round(performance.now() - t)];
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, f, ms = 15000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(200);
  }
};

console.log(`# FragmentDO scenario on ${kind}`);
try {
  await host.start();
  await api.login();

  // 1. create a runtime, upload the archive, install it, call it
  const [, created] = await timed(() =>
    rt("create", { id: RUNTIME, owner: "alice", application: "demo" }),
  );
  line(`create runtime: ${created} ms`);
  await assert.rejects(rt("install", ID), /No fragment or feature/);
  line("install before upload refused");
  const stored = await api.admin("/admin/fragments", v1, "PUT");
  line("upload v1:", stored);
  const [, installed] = await timed(() => rt("install", ID));
  line(`install (runtime facet restarts on runtime@<new version>): ${installed} ms`);
  const [first, firstMs] = await timed(() => run(`${ID}/bump`));
  assert.equal(first.count, 1);
  assert.equal(first.version, "1.0.0");
  line(`bump (instance facet starts): ${firstMs} ms`, first);
  const [warm, warmMs] = await timed(() => run(`${ID}/bump`));
  assert.equal(warm.count, 2);
  line(`bump (warm): ${warmMs} ms`, warm);
  const runtimeSup = await supervision("runtime", RUNTIME);
  const instanceSup = await supervision("fragment", `${RUNTIME}/${ID}`);
  assert.equal(runtimeSup.workers.length, 1);
  assert.match(runtimeSup.workers[0], /^runtime@\d+$/);
  assert.equal(instanceSup.workers.length, 1);
  assert.equal(instanceSup.workers[0], `${ID}@${v1.manifest.runtime.hash}`);
  line("one dynamic worker in each object:", {
    runtime: runtimeSup.workers,
    instance: instanceSup.workers,
  });
  // the server half's other methods, through the supervisor directly
  const invoke = (method, args = [], key) =>
    api.admin("/admin/invoke", { runtime: RUNTIME, fragment: ID, method, args, key });
  const loops = (await invoke("burn", [50])).value;
  assert.ok(loops > 0);
  const bytes = (await invoke("write", [64])).value;
  assert.equal(bytes, 64 * 1024);
  line("burn 50 ms, write 64 KB into the facet's SQLite:", { loops, bytes });

  // 2. restart the host: the counter is kept, the alarm fires through the supervisor
  const at = (await invoke("arm", [2500])).value;
  const armed = await supervision("fragment", `${RUNTIME}/${ID}`);
  assert.equal(armed.alarm, at);
  line("alarm armed in the facet, held by the supervisor:", new Date(at).toISOString());
  await host.stop();
  await host.start();
  await api.login();
  const [kept, coldMs] = await timed(() => run(`${ID}/read`));
  assert.equal(kept.count, 2);
  line(`after restart, read (cold: both facets start): ${coldMs} ms`, kept);
  const fired = await until("the alarm", async () => {
    const s = (await invoke("read")).value;
    return s.alarms >= 1 && s;
  });
  line("the alarm fired through the supervisor:", fired);

  // 3. upload v2: both supervisors restart their facets, the data stays
  line("upload v2:", await api.admin("/admin/fragments", v2, "PUT"));
  const upgraded = await run(`${ID}/bump`);
  assert.equal(upgraded.version, "1.1.0");
  assert.equal(upgraded.count, 3);
  const sup2 = await supervision("fragment", `${RUNTIME}/${ID}`);
  assert.equal(sup2.code, `${ID}@${v2.manifest.runtime.hash}`);
  assert.equal(sup2.workers.length, 1);
  const rsup2 = await supervision("runtime", RUNTIME);
  assert.notEqual(rsup2.code, runtimeSup.code);
  line("v2 runs, the count kept:", { value: upgraded, instance: sup2.code, runtime: rsup2.code });
  const bytes2 = (await invoke("write", [1])).value;
  assert.equal(bytes2, 65 * 1024);
  line("the facet's own table kept across the code change:", bytes2);

  // 4. remove, unload, reinstall: the data is kept
  line("remove from the runtime:", await rt("remove", ID));
  line("unload from the store:", await api.admin(`/admin/fragments?id=${ID}`, undefined, "DELETE"));
  await assert.rejects(rt("install", ID), /No fragment or feature/);
  line("install after unload refused");
  await api.admin("/admin/fragments", v2, "PUT");
  await rt("install", ID);
  const again = await run(`${ID}/read`);
  assert.equal(again.count, 3);
  line("reinstalled, the count kept:", again);

  // 5. keyed instances: their own objects and counters
  const k1 = await run(`${ID}/bump`, { key: "k1" });
  const k1b = await run(`${ID}/bump`, { key: "k1" });
  const k2 = await run(`${ID}/bump`, { key: "k2" });
  assert.deepEqual([k1.count, k1b.count, k2.count, k1.key, k2.key], [1, 2, 1, "k1", "k2"]);
  assert.equal((await run(`${ID}/read`)).count, 3);
  const s1 = await supervision("fragment", `${RUNTIME}/${ID}:k1`);
  const s2 = await supervision("fragment", `${RUNTIME}/${ID}:k2`);
  assert.equal(s1.code, s2.code);
  line("keyed instances, each its object and counter, one code id:", {
    k1: k1b.count,
    k2: k2.count,
    code: s1.code,
  });
  // a keyed instance's alarm reaches its own supervisor, not another of the same code
  await invoke("arm", [500], "k2");
  const k2fired = await until("k2's alarm", async () => {
    const s = (await invoke("read", [], "k2")).value;
    return s.alarms >= 1 && s;
  });
  assert.equal((await invoke("read", [], "k1")).value.alarms, 0);
  line("k2's alarm fired in k2 only:", k2fired);

  console.log("\nOK");
} catch (e) {
  console.log(`\nFAILED: ${e?.stack ?? e}`);
  if (host.stderr) console.log(`--- host stderr (tail) ---\n${host.stderr.slice(-4000)}`);
  process.exitCode = 1;
} finally {
  await host.stop();
  await host.close?.();
}
