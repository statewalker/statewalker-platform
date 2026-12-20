// PROTOTYPE (statewalker/statewalker-root#978): rebalancing and failover of fragment instances on
// a cluster of nodes sharing one RustFS bucket (node.mjs: CellB's workerdBucket for leases, claims,
// fencing and the objects' state; placement, draining, fast detection and notifications added).
//
//   node failover/failover.mjs <rebalance|failover|fencing|alarms|all> [--objects N]
//
// - rebalance: 3 nodes, a node joins, a node leaves cleanly, under a load of reads and writes
//   through the link layer: time until every object is on its placement target, what callers saw.
// - failover: SIGKILL of a node under three policies (lease 20 s, lease 5 s, fast: the peer stream's
//   close fences the dead node's record): time until every object answers again, with its state.
// - fencing: nodes SIGKILLed and SIGSTOPped (a zombie, resumed later) during writes; every
//   acknowledged write must be in the final state, and nothing the zombie acknowledges after it was
//   fenced may be missing from it.
// - alarms: alarms due while no node owns their objects (owner killed), and across a drain.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Links } from "./links.mjs";
import { placeOn } from "./placement.mjs";

const root = join(import.meta.dirname, "..");
const which = process.argv[2] ?? "all";
const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : d;
};
const OBJECTS = arg("objects", 120);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = [];
const log = (s) => {
  console.log(s);
  out.push(s);
};
const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] : null;
};

// ---- RustFS ------------------------------------------------------------------------------------
const S3 = "http://127.0.0.1:9200";
async function rustfs() {
  const up = () => fetch(`${S3}/health`).then((r) => r.ok, () => false);
  if (!(await up())) {
    const bin = process.env.RUSTFS_BIN ?? join(root, ".data/rustfs/rustfs");
    if (!existsSync(bin)) throw new Error(`RustFS not found at ${bin}: run ../cluster.mjs once, or set RUSTFS_BIN`);
    const data = join(root, ".data/rustfs/data");
    mkdirSync(data, { recursive: true });
    spawn(bin, ["server", "--address", "127.0.0.1:9200", data], {
      env: { ...process.env, RUSTFS_ACCESS_KEY: "rustfsadmin", RUSTFS_SECRET_KEY: "rustfssecret" },
      stdio: "ignore",
      detached: true,
    }).unref();
    for (let i = 0; i < 60 && !(await up()); i++) await sleep(500);
  }
  const { s3ObjectStore } = await import("@statewalker/cellb");
  const s = s3ObjectStore({ endpoint: S3, bucket: "cells", region: "us-east-1", accessKeyId: "rustfsadmin", secretAccessKey: "rustfssecret" });
  // conditional writes are what fencing rests on: check RustFS refuses a stale one
  const k = `probe-${Date.now()}`;
  const e1 = await s.put(k, new Uint8Array([1]), { ifNoneMatch: "*" });
  await s.put(k, new Uint8Array([2]), { ifMatch: e1 });
  const stale = await s.put(k, new Uint8Array([3]), { ifMatch: e1 }).then(() => "accepted", () => "refused");
  const dup = await s.put(k, new Uint8Array([4]), { ifNoneMatch: "*" }).then(() => "accepted", () => "refused");
  if (stale !== "refused" || dup !== "refused") throw new Error(`RustFS conditional writes: stale ${stale}, if-none-match ${dup}`);
  return s;
}

// ---- nodes -------------------------------------------------------------------------------------
let PREFIX;
let nodes = new Map(); // id → { proc, port, url, env, stderr }
let nextPort = 8901;
async function startNode(id, env = {}) {
  const port = nextPort++;
  const n = { id, port, url: `http://127.0.0.1:${port}`, stderr: "", exited: null };
  n.proc = spawn(process.execPath, ["--no-warnings", join(import.meta.dirname, "node.mjs")], {
    cwd: root,
    env: { ...process.env, NODE: id, PORT: String(port), PREFIX, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  n.proc.stderr.on("data", (d) => {
    n.stderr += d;
    if (process.env.VERBOSE) process.stderr.write(d);
  });
  n.proc.once("exit", (code, signal) => (n.exited = { code, signal }));
  await new Promise((resolve, reject) => {
    n.proc.stdout.on("data", (d) => String(d).includes("READY") && resolve());
    n.proc.once("exit", () => reject(new Error(`${id} exited: ${n.stderr.slice(-2000)}`)));
  });
  nodes.set(id, n);
  return n;
}
const stop = async (id, signal) => {
  const n = nodes.get(id);
  const gone = new Promise((r) => (n.exited ? r() : n.proc.once("exit", r)));
  n.proc.kill(signal);
  if (signal !== "SIGSTOP" && signal !== "SIGCONT") await Promise.race([gone, sleep(30000)]);
};
const killAll = async () => {
  for (const n of nodes.values()) {
    if (!n.exited) {
      n.proc.kill("SIGCONT");
      n.proc.kill("SIGKILL");
    }
  }
  await sleep(300);
  nodes = new Map();
};
const live = () => [...nodes.values()].filter((n) => !n.exited && !n.stopped);
const get = (n, path) => fetch(`${n.url}${path}`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json());
const call = async (n, body, timeout = 5000) => {
  const r = await fetch(`${n.url}/call`, { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) }).then((r) => r.json());
  if (r.error) throw Object.assign(new Error(r.error), { retry: r.retry });
  return r;
};
/** Until every live node serves the same set of nodes: the live ones. */
async function converged(maxMs = 15000) {
  const want = live().map((n) => n.id).sort().join();
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    const views = await Promise.all(live().map((n) => get(n, "/admin/owned").then((r) => r.serving.join(), () => "")));
    if (views.every((v) => v === want)) return Date.now() - t0;
    await sleep(100);
  }
  throw new Error(`the nodes did not converge on ${want}`);
}
const newCluster = (label) => {
  PREFIX = `failover/${label}-${Date.now()}`;
};

/** Where each object runs, and whether that is its target over the serving nodes. */
async function placement(names) {
  const owner = new Map();
  for (const n of live()) {
    const r = await get(n, "/admin/owned").catch(() => ({ owned: [] }));
    for (const name of r.owned) owner.set(name, n.id);
  }
  const serving = live().map((n) => n.id).sort();
  let onTarget = 0;
  let unowned = 0;
  const per = {};
  for (const name of names) {
    const o = owner.get(name);
    if (!o) unowned++;
    else per[o] = (per[o] ?? 0) + 1;
    if (o && o === placeOn(name, serving)) onTarget++;
  }
  return { onTarget, unowned, per, total: names.length, owner };
}
const moved = (a, b) => [...b.owner].filter(([n, o]) => a.owner.get(n) !== o).length;
const placementLine = (p) =>
  `${p.onTarget}/${p.total} on target, ${p.unowned} not open; per node ${JSON.stringify(p.per)}`;

/** Polls until every OPEN object is on its target (objects open on demand: idle ones may not be). */
async function untilOnTarget(names, maxMs = 60000) {
  const t0 = Date.now();
  for (;;) {
    const p = await placement(names);
    if (p.onTarget === p.total) return { ms: Date.now() - t0, ...p };
    if (Date.now() - t0 > maxMs) return { ms: null, ...p };
    await sleep(100);
  }
}

/**
 * A load through the link layer: `writers` loops, each appending unique values (with call ids)
 * and reading, over the objects. Records every acknowledged value, latencies and errors.
 */
function load(links, names, { writers = 8, gapMs = 0 } = {}) {
  const st = { stop: false, acked: new Map(), errors: [], lat: [], ops: 0, adapterNotices: 0, t0: Date.now() };
  const proxies = names.map((n) => links.link(n, { onInvalidate: () => st.adapterNotices++ }));
  st.done = Promise.all(
    Array.from({ length: writers }, async (_, w) => {
      let i = 0;
      while (!st.stop) {
        const k = (w * 7919 + i++) % names.length;
        const value = `w${w}-${i}`;
        const t = Date.now();
        try {
          if (i % 3 === 0) await proxies[k].read();
          else {
            await proxies[k].append(value, { callId: randomUUID() });
            if (!st.acked.has(names[k])) st.acked.set(names[k], []);
            st.acked.get(names[k]).push(value);
          }
          st.lat.push({ t, ms: Date.now() - t });
          st.ops++;
        } catch (e) {
          st.errors.push({ t, error: String(e.message).slice(0, 160) });
        }
        if (gapMs) await sleep(gapMs);
      }
    }),
  );
  return st;
}
const window = (st, from, to) => st.lat.filter((l) => l.t >= from && l.t < to).map((l) => l.ms);

/** Every acknowledged value is in its object's log, once; returns the counts. */
async function verify(names, acked, extra = new Map()) {
  let lost = 0;
  let dups = 0;
  let checked = 0;
  const lostSamples = [];
  for (const name of names) {
    let r;
    for (let a = 0; a < 20; a++) {
      try {
        r = (await call(live()[a % live().length], { name, method: "read" })).value;
        break;
      } catch {
        await sleep(250);
      }
    }
    if (!r) throw new Error(`${name} does not answer`);
    const seen = new Map();
    for (const v of r.log) seen.set(v, (seen.get(v) ?? 0) + 1);
    for (const v of [...(acked.get(name) ?? []), ...(extra.get(name) ?? [])]) {
      checked++;
      if (!seen.has(v)) {
        lost++;
        if (lostSamples.length < 5) lostSamples.push(`${name}:${v}`);
      } else if (seen.get(v) > 1) dups++;
    }
  }
  return { checked, lost, dups, lostSamples };
}

async function seed(names) {
  await converged();
  const links = new Links(new Map(live().map((n) => [n.id, n.url])));
  links.watch();
  const ps = names.map((n) => links.link(n));
  for (let i = 0; i < names.length; i += 20)
    await Promise.all(
      ps.slice(i, i + 20).map(async (p, j) => {
        await p.key(`k${i + j}`, { safe: true });
        await p.append("seed", { callId: `seed-${names[i + j]}` });
      }),
    );
  return links;
}

// ---- scenarios ---------------------------------------------------------------------------------
const results = {};

async function rebalance() {
  log(`\n## Rebalancing: a node joins, a node leaves (${OBJECTS} objects, lease 20 s, fast detection)`);
  newCluster("rebalance");
  const env = { FAST: "1", TTL: "20000" };
  for (const id of ["n0", "n1", "n2"]) await startNode(id, env);
  const names = Array.from({ length: OBJECTS }, (_, i) => `alice/demo/org.example.counter:k${i}`);
  const t0 = Date.now();
  const links = await seed(names);
  log(`seeded ${OBJECTS} instances (a key and a write each) through the link layer in ${Date.now() - t0} ms`);
  const p0 = await placement(names);
  log(`placement after seeding: ${placementLine(p0)}`);
  const st = load(links, names);
  await sleep(3000);

  const tj = Date.now();
  await startNode("n3", env);
  links.nodes.set("n3", nodes.get("n3").url);
  links.watch();
  const joined = await untilOnTarget(names);
  const tjEnd = Date.now();
  await sleep(2000);
  log(`join n3: every object on its target ${joined.ms} ms after the node started; ${moved(p0, joined)} of ${OBJECTS} moved (ideal ${Math.round(OBJECTS / 4)}); ${placementLine(joined)}`);

  const tl = Date.now();
  await stop("n1", "SIGTERM");
  nodes.get("n1").stopped = true;
  const left = await untilOnTarget(names);
  const tlEnd = Date.now();
  log(`leave n1 (SIGTERM): every object on its target ${tlEnd - tl} ms after the signal (n1 exited after ${tlEnd - tl - (left.ms ?? 0)} ms); ${moved(joined, left)} moved (n1 led ${joined.per.n1}); ${placementLine(left)}`);
  await sleep(2000);
  st.stop = true;
  await st.done;
  const before = window(st, st.t0, tj);
  const during = window(st, tj, tjEnd + 1000);
  const duringLeave = window(st, tl, tlEnd + 1000);
  log(
    `load: ${st.ops} calls, ${st.errors.length} errors seen by adapters${st.errors.length ? ` (first: ${st.errors[0].error})` : ""}; adapters notified ${st.adapterNotices} times; links retried ${links.stats.retried}`,
  );
  log(`latency p50/p99 ms: steady ${pct(before, 50)}/${pct(before, 99)}, during join ${pct(during, 50)}/${pct(during, 99)}, during leave ${pct(duringLeave, 50)}/${pct(duringLeave, 99)}`);
  const v = await verify(names, st.acked);
  log(`state: ${v.checked} acknowledged writes checked, ${v.lost} lost, ${v.dups} applied twice`);
  const keysOk = (await call(live()[0], { name: names[5], method: "read" })).value.keys.join();
  log(`keyed-instance registry of ${names[5]} after two moves: ${keysOk}`);
  links.close();
  results.rebalance = { join: { ...joined, owner: undefined, moved: moved(p0, joined) }, leave: { ...left, owner: undefined, ms: tlEnd - tl, moved: moved(joined, left) }, errors: st.errors.length, ops: st.ops, notices: st.adapterNotices, retried: links.stats.retried, latency: { steady: [pct(before, 50), pct(before, 99)], join: [pct(during, 50), pct(during, 99)], leave: [pct(duringLeave, 50), pct(duringLeave, 99)] }, verify: v };
  await killAll();
}

async function failoverOnce(label, env) {
  newCluster(`failover-${label}`);
  for (const id of ["n0", "n1", "n2"]) await startNode(id, env);
  const names = Array.from({ length: 60 }, (_, i) => `alice/demo/org.example.counter:k${i}`);
  const links = await seed(names);
  const st = load(links, names, { writers: 6 });
  await sleep(2000);
  const p = await placement(names);
  const victimNames = [];
  for (const n of live()) if (n.id === "n2") for (const name of (await get(n, "/admin/owned")).owned) victimNames.push(name);
  const tk = Date.now();
  await stop("n2", "SIGKILL");
  nodes.get("n2").stopped = true;
  // every object n2 led, probed directly (no link layer) until it answers on a survivor
  const recovered = new Map();
  await Promise.all(
    victimNames.map(async (name, i) => {
      while (Date.now() - tk < 60000) {
        try {
          const r = await call(live()[i % live().length], { name, method: "read" }, 2000);
          recovered.set(name, { ms: Date.now() - tk, node: r.node, log: r.value.log.length });
          return;
        } catch {
          await sleep(100);
        }
      }
    }),
  );
  const ms = [...recovered.values()].map((r) => r.ms);
  await sleep(1000);
  st.stop = true;
  await st.done;
  const errs = st.errors.filter((e) => e.t >= tk);
  const v = await verify(names, st.acked);
  const firstDown = links.stats.signals.find((s) => s.node === "n2");
  const r = {
    victimObjects: victimNames.length,
    recovered: recovered.size,
    firstMs: pct(ms, 0),
    p50Ms: pct(ms, 50),
    allMs: recovered.size === victimNames.length ? Math.max(...ms) : null,
    runtimeToldMs: firstDown ? firstDown.at - tk : null,
    runtimeToldBy: firstDown ? `${firstDown.from}: ${firstDown.reason}` : null,
    adapterErrors: errs.length,
    firstAdapterError: errs[0]?.error ?? null,
    notices: st.adapterNotices,
    retried: links.stats.retried,
    verify: v,
    placedBefore: p.per,
  };
  log(
    `${label}: n2 led ${r.victimObjects} objects; the runtime was told after ${r.runtimeToldMs} ms (${r.runtimeToldBy}); first answered again after ${r.firstMs} ms, half after ${r.p50Ms} ms, all after ${r.allMs} ms; adapters saw ${r.adapterErrors} errors${r.firstAdapterError ? ` (first: ${r.firstAdapterError})` : ""}, ${r.retried} calls retried; ${v.checked} acknowledged writes checked, ${v.lost} lost, ${v.dups} twice`,
  );
  links.close();
  await killAll();
  return r;
}

async function failover() {
  log("\n## Failover after a SIGKILL (3 nodes, 60 objects, 6 writers through the link layer)");
  results.failover = {
    lease20: await failoverOnce("lease 20 s (today)", { FAST: "0", TTL: "20000" }),
    lease5: await failoverOnce("lease 5 s", { FAST: "0", TTL: "5000" }),
    fast: await failoverOnce("fast: stream closed → record fenced (lease 20 s)", { FAST: "1", TTL: "20000" }),
  };
}

async function fencing() {
  const ROUNDS = arg("rounds", 3);
  log(`\n## Fencing: kills and zombies during writes (4 nodes, 40 objects, 8 writers, ${ROUNDS} rounds of each)`);
  newCluster("fencing");
  const env = { FAST: "1", FENCE_ON_SILENCE: "1", SILENCE_MS: "1000", TTL: "20000" };
  for (const id of ["n0", "n1", "n2", "n3"]) await startNode(id, env);
  const names = Array.from({ length: 40 }, (_, i) => `alice/demo/org.example.counter:f${i}`);
  const links = await seed(names);
  const st = load(links, names, { writers: 8 });
  const late = new Map(); // writes the zombie acknowledged after it resumed
  let zombieRefused = 0;
  let zombieAcked = 0;
  let zombieFencedOthers = 0;
  let next = 4;
  const rounds = [];
  for (let r = 0; r < ROUNDS * 2; r++) {
    await sleep(2500);
    const victim = live()[Math.floor(Math.random() * live().length)];
    const owned = (await get(victim, "/admin/owned")).owned;
    if (r % 2 === 0) {
      await stop(victim.id, "SIGKILL");
      victim.stopped = true;
      rounds.push(`SIGKILL ${victim.id} (led ${owned.length})`);
    } else {
      // a zombie: paused with calls in flight and more queued at it, fenced by its peers'
      // silence, its objects claimed by survivors, then resumed
      const pending = owned.slice(0, 10).map((name, i) => {
        const value = `zombie-${r}-${i}`;
        return call(victim, { name, method: "append", args: [value], callId: randomUUID() }, 60000).then(
          (res) => {
            zombieAcked++;
            if (!late.has(name)) late.set(name, []);
            late.get(name).push(value);
            return res;
          },
          () => zombieRefused++,
        );
      });
      await sleep(5); // the calls reach it
      victim.proc.kill("SIGSTOP");
      const mark = victim.stderr.length;
      victim.stopped = true;
      await sleep(4000); // silence → fenced → its objects claimed by the writers' retries
      victim.proc.kill("SIGCONT");
      await Promise.all(pending);
      await sleep(1500);
      const fenced = victim.exited
        ? `exited ${victim.exited.code}`
        : (await get(victim, "/admin/owned").catch(() => ({}))).fenced;
      const lines = victim.stderr.slice(mark).split("\n");
      const fencedOthers = lines.filter((l) => / fenced n\d/.test(l) && !l.includes("fenced by")).length;
      zombieFencedOthers += fencedOthers;
      rounds.push(`SIGSTOP ${victim.id} 4 s then SIGCONT (led ${owned.length}; after resume: ${fenced}; peers it fenced: ${fencedOthers})`);
      await stop(victim.id, "SIGKILL");
    }
    const id = `n${next++}`;
    await startNode(id, env);
    links.nodes.set(id, nodes.get(id).url);
    links.watch();
  }
  await sleep(3000);
  st.stop = true;
  await st.done;
  for (const r of rounds) log(`- ${r}`);
  const v = await verify(names, st.acked, late);
  log(
    `writes: ${st.ops} calls acknowledged, ${st.errors.length} failed at the adapters${st.errors.length ? ` (first: ${st.errors[0].error})` : ""}; zombie calls after resume: ${zombieAcked} acknowledged, ${zombieRefused} refused`,
  );
  log(`**${v.checked} acknowledged writes checked: ${v.lost} lost, ${v.dups} applied twice**${v.lost ? ` e.g. ${v.lostSamples.join(", ")}` : ""}`);
  results.fencing = { zombieFencedOthers, rounds, ops: st.ops, adapterErrors: st.errors.length, firstError: st.errors[0]?.error ?? null, zombieAcked, zombieRefused, verify: v };
  links.close();
  await killAll();
}

async function alarms() {
  log("\n## Alarms due while no node owns the object, and across a drain (3 nodes, fast detection)");
  newCluster("alarms");
  const env = { FAST: "1", TTL: "20000" };
  for (const id of ["n0", "n1", "n2"]) await startNode(id, env);
  const names = Array.from({ length: 30 }, (_, i) => `alice/demo/org.example.counter:a${i}`);
  const links = await seed(names);
  const ownedBy = async (id) => (await get(nodes.get(id), "/admin/owned")).owned;
  const fire = async (label, victim, signal) => {
    const mine = (await ownedBy(victim)).slice(0, 8);
    const due = 1500;
    const armedAt = Date.now();
    const before = new Map();
    await Promise.all(
      mine.map(async (name) => {
        before.set(name, (await call(nodes.get(victim), { name, method: "read" })).value.alarms);
        await call(nodes.get(victim), { name, method: "arm", args: [due] });
      }),
    );
    await stop(victim, signal);
    nodes.get(victim).stopped = true;
    const fired = new Map();
    while (fired.size < mine.length && Date.now() - armedAt < 60000) {
      for (const name of mine) {
        if (fired.has(name)) continue;
        // read on the node that already owns it, if any: a read opens it (which fires an overdue
        // alarm) only on the probe's own entry, so probe the owners first
        const owners = await Promise.all(live().map((n) => get(n, "/admin/owned").catch(() => ({ owned: [] }))));
        const at = live().find((_, i) => owners[i].owned.includes(name));
        if (!at) continue;
        const r = await call(at, { name, method: "read" }).catch(() => null);
        if (r && r.value.alarms > before.get(name)) {
          // the lateness the object itself recorded when its alarm ran: alarm@<node>+<ms>
          const entry = r.value.log.filter((v) => v.startsWith("alarm@")).at(-1);
          fired.set(name, { ms: Number(entry.split("+")[1].replace("ms", "")), entry });
        }
      }
      await sleep(200);
    }
    const late = [...fired.values()].map((f) => f.ms);
    log(
      `${label}: ${fired.size}/${mine.length} alarms fired on survivors without a call to their objects; late by (recorded by the object): min ${pct(late, 0)} ms, max ${Math.max(...late)} ms (${[...fired.values()][0]?.entry})`,
    );
    return { fired: fired.size, of: mine.length, lateMin: pct(late, 0), lateMax: Math.max(...late) };
  };
  results.alarms = {
    kill: await fire("owner killed before the alarms were due", "n2", "SIGKILL"),
    drain: await fire("owner drained (SIGTERM) before the alarms were due", "n0", "SIGTERM"),
  };
  links.close();
  await killAll();
}

try {
  await rustfs();
  log(`# Rebalancing and failover of fragment instances over RustFS (${new Date().toISOString()})`);
  if (which === "rebalance" || which === "all") await rebalance();
  if (which === "failover" || which === "all") await failover();
  if (which === "fencing" || which === "all") await fencing();
  if (which === "alarms" || which === "all") await alarms();
  log("\nDONE");
} catch (e) {
  log(`\nRUN FAILED: ${e?.stack ?? e}`);
  for (const n of nodes.values()) log(`--- ${n.id} stderr (tail) ---\n${n.stderr.slice(-1500)}`);
  process.exitCode = 1;
} finally {
  await killAll();
  mkdirSync(join(root, "results"), { recursive: true });
  writeFileSync(join(root, `results/failover-${which}.txt`), `${out.join("\n")}\n`);
  writeFileSync(join(root, `results/failover-${which}.json`), `${JSON.stringify(results, null, 2)}\n`);
}
