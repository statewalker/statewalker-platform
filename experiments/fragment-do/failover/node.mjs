// PROTOTYPE (statewalker/statewalker-root#978): one node of a cluster whose fragment instances
// (FragmentDO objects) move to their placement targets and fail over fast, with their state.
//
// Storage and fencing are CellB's own `workerdBucket` (cellb.dev packages/cellb/src/bucket/
// workerd-cells.ts) over RustFS, in workerd's bucket format: the node lease `v1/nodes/<node>.json`,
// the leader record claimed with the next epoch, one log batch per acknowledged commit, a commit
// acknowledged only once its batch is in the bucket and leader.json still names this session.
// What this file adds, and what #978 asks to design:
//
// - placement: weighted rendezvous hashing of the object's name over the serving nodes;
// - draining: an owner that is no longer an object's target finishes its calls in flight,
//   releases it (as on a clean stop) and sends the calls that waited to the target;
// - fast failure detection: every node holds a stream to every peer (`/events`); a stream the
//   peer's kernel closes means its process is gone, and a survivor FENCES THE PEER'S NODE RECORD
//   (a conditional write that expires it) so the objects it led can be claimed at once instead of
//   after its lease; a silent stream (a paused or partitioned peer) is fenced the same way only
//   with FENCE_ON_SILENCE=1, else it waits for the lease;
// - notifications: `/events` also carries `moved` and `down` to the app runtime's link layer;
// - state: an instance is a root database (the supervisor's keyed-instance registry and alarm) and
//   its facet's database (the fragment's own tables), both lanes of one object in the bucket.
//
// Env: NODE, PORT, PREFIX (the bucket prefix), TTL (lease ms, default 20000), WEIGHT (default 1),
// FAST=1 (fence a peer whose stream closed), FENCE_ON_SILENCE=1, SILENCE_MS (default 1000).
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { s3ObjectStore, workerdBucket } from "@statewalker/cellb";
import { placeOn } from "./placement.mjs";

const NODE = process.env.NODE;
const PORT = Number(process.env.PORT);
const TTL = Number(process.env.TTL ?? 20000);
const WEIGHT = Number(process.env.WEIGHT ?? 1);
const FAST = process.env.FAST === "1";
const FENCE_ON_SILENCE = process.env.FENCE_ON_SILENCE === "1";
const SILENCE_MS = Number(process.env.SILENCE_MS ?? 1000);
const SCAN_MS = Number(process.env.SCAN_MS ?? 500);
const ADDRESS = `127.0.0.1:${PORT}`;
const CLASS = "FragmentDO";
const enc = new TextEncoder();
const dec = new TextDecoder();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => process.stderr.write(`[${NODE} ${Date.now() % 100000}] ${a.join(" ")}\n`);

const sqlite = await sqlite3InitModule({ print: () => {}, printErr: () => {} });
const store = s3ObjectStore({
  endpoint: process.env.S3_ENDPOINT ?? "http://127.0.0.1:9200",
  bucket: "cells",
  prefix: process.env.PREFIX,
  region: "us-east-1",
  accessKeyId: "rustfsadmin",
  secretAccessKey: "rustfssecret",
});
const bucket = workerdBucket(store, { node: NODE, address: ADDRESS, leaseTtlMs: TTL });

// ---- SQLite images ------------------------------------------------------------------------------
const openDb = (image) => {
  const db = new sqlite.oo1.DB(":memory:");
  if (image instanceof Uint8Array && image.length) {
    const p = sqlite.wasm.allocFromTypedArray(image);
    const rc = sqlite.capi.sqlite3_deserialize(
      db.pointer,
      "main",
      p,
      image.length,
      image.length,
      sqlite.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite.capi.SQLITE_DESERIALIZE_RESIZEABLE,
    );
    if (rc) throw new Error(`deserialize: ${rc}`);
  }
  return db;
};
const imageOf = (db) => sqlite.capi.sqlite3_js_db_export(db.pointer);

// ---- membership and placement ------------------------------------------------------------------
/** node → { address, weight, expires, draining } from the bucket (v1/nodes + placement/). */
let members = new Map();
let serving = [NODE];
const suspects = new Map(); // node → reason, until its record says otherwise
const placementKey = `placement/${NODE}.json`;
let draining = false;

const target = (name) =>
  placeOn(name, serving, Object.fromEntries([...members].map(([n, m]) => [n, m.weight ?? 1])));

async function readRecord(node) {
  const o = await store.get(`v1/nodes/${node}.json`).catch(() => undefined);
  return o ? { rec: JSON.parse(dec.decode(o.body)), etag: o.etag } : undefined;
}

async function scan() {
  const t = Date.now();
  const next = new Map();
  for (const key of await store.list("v1/nodes/")) {
    const o = await store.get(key).catch(() => undefined);
    if (!o) continue;
    const r = JSON.parse(dec.decode(o.body));
    if (r.expires_ms <= t || r.fenced_by) continue;
    next.set(r.node, { address: r.address, weight: 1, expires: r.expires_ms, draining: !!r.draining });
  }
  for (const key of await store.list("placement/")) {
    const o = await store.get(key).catch(() => undefined);
    if (!o) continue;
    const p = JSON.parse(dec.decode(o.body));
    const m = next.get(p.node);
    if (m) Object.assign(m, { weight: p.weight, draining: m.draining || p.draining });
  }
  if (!draining) next.set(NODE, { ...(next.get(NODE) ?? {}), address: ADDRESS, weight: WEIGHT });
  for (const [n] of suspects) if (!next.has(n)) suspects.delete(n);
  const before = serving.join();
  members = next;
  serving = [...next]
    .filter(([n, m]) => !m.draining && !suspects.has(n) && !(n === NODE && draining))
    .map(([n]) => n)
    .sort();
  if (serving.join() !== before) {
    log(`serving: ${serving.join(",")}`);
    emit({ type: "members", serving });
    rebalance();
  } else if ([...objects.values()].some((o) => o.state === "active" && target(o.name) !== NODE)) {
    // an object opened here by a call that raced a membership change: move it too
    rebalance();
  }
  watchPeers();
}

// ---- peer streams: failure detection -------------------------------------------------------------
const watching = new Map(); // peer → { ctrl, last }
function watchPeers() {
  for (const [peer, m] of members) {
    if (peer === NODE || watching.has(peer) || suspects.has(peer)) continue;
    const ctrl = new AbortController();
    const w = { ctrl, last: Date.now(), address: m.address };
    watching.set(peer, w);
    (async () => {
      let why = "closed";
      try {
        const res = await fetch(`http://${m.address}/events?from=${NODE}`, { signal: ctrl.signal });
        const reader = res.body.getReader();
        for (;;) {
          const { done } = await reader.read();
          if (done) break;
          w.last = Date.now();
        }
      } catch (e) {
        why = ctrl.signal.aborted ? "aborted" : `error ${e.cause?.code ?? e.message}`;
      }
      if (watching.get(peer) === w) watching.delete(peer);
      if (why !== "aborted" && !closing) peerDown(peer, `stream ${why}`, true);
    })();
  }
}
let lastTick = Date.now();
setInterval(() => {
  const t = Date.now();
  // This node's own loop stood still (paused, swapped out, a long GC): the silence it measured
  // is its own, not its peers'. Found by the zombie test: a node resumed after SIGSTOP saw every
  // peer silent and fenced them all.
  const stalled = t - lastTick > 500;
  lastTick = t;
  if (stalled) {
    log(`own loop stalled: not suspecting anyone this round`);
    for (const w of watching.values()) w.last = t;
    return;
  }
  for (const [peer, w] of watching)
    if (t - w.last > SILENCE_MS) {
      w.ctrl.abort();
      watching.delete(peer);
      peerDown(peer, `silent ${t - w.last} ms`, false);
    }
}, 100).unref();

/**
 * A peer looks dead. Its stream closed by its kernel (`closed`): its process is gone. Fencing its
 * node record (expired, `fenced_by`) lets every node claim what it led now; if it is alive after
 * all, its leader records are taken by those claims, so its commits fail `stillOurs` and nothing
 * it writes after a claim is acknowledged (and it fences itself on reading the record).
 */
async function peerDown(peer, reason, closed) {
  if (suspects.has(peer) || !members.has(peer)) return;
  const fence = FAST && (closed || FENCE_ON_SILENCE);
  log(`peer ${peer} down? ${reason}${fence ? " → fencing its record" : " → waiting for its lease"}`);
  suspects.set(peer, reason);
  emit({ type: "down", node: peer, reason, fenced: fence });
  if (fence) {
    // only a node whose own record is live may fence another (a fenced or lapsed node, or one
    // that was paused, must not take its peers down with it)
    const mine = await readRecord(NODE);
    if (!mine || mine.rec.fenced_by || mine.rec.expires_ms <= Date.now()) {
      log(`not fencing ${peer}: this node's own record is ${mine?.rec.fenced_by ? "fenced" : "not live"}`);
      return selfFenced(mine?.rec.fenced_by ?? "lapsed");
    }
    const cur = await readRecord(peer);
    if (cur && !cur.rec.fenced_by && cur.rec.expires_ms > Date.now()) {
      const rec = { ...cur.rec, expires_ms: 0, instance: -1, fenced_by: NODE, fenced_at: Date.now() };
      await store
        .put(`v1/nodes/${peer}.json`, enc.encode(JSON.stringify(rec)), { ifMatch: cur.etag })
        .then(
          () => log(`fenced ${peer}`),
          (e) => log(`fencing ${peer} lost a race: ${e.message}`),
        );
    }
  }
  await scan().catch(() => {});
}

/** This node's own record fenced by a peer: stop acknowledging at once (belt and braces). */
let fenced = false;
setInterval(async () => {
  if (fenced || closing) return;
  const cur = await readRecord(NODE);
  if (cur?.rec.fenced_by) selfFenced(cur.rec.fenced_by);
}, Math.max(250, Math.min(1000, TTL / 6))).unref();
/** Fenced: drop every object (no release: they are claimed elsewhere), then exit to be restarted. */
function selfFenced(by) {
  if (fenced) return;
  fenced = true;
  log(`fenced by ${by}: dropping every object, acknowledging nothing, exiting`);
  for (const o of objects.values()) o.lost(new Error("node fenced"));
  emit({ type: "down", node: NODE, reason: "fenced", fenced: true });
  setTimeout(() => process.exit(75), 300);
}

// ---- events: peers and the app runtime's link layer ------------------------------------------------
const listeners = new Set();
function emit(e) {
  const line = `${JSON.stringify({ ...e, from: NODE, at: Date.now() })}\n`;
  for (const res of listeners) res.write(line);
}
setInterval(() => {
  for (const res of listeners) res.write("\n"); // heartbeat
}, 200).unref();

// ---- objects -------------------------------------------------------------------------------------
const objects = new Map(); // name → Obj
const opening = new Map();
const idOf = (name) => createHash("sha256").update(name).digest("hex");
const rootKey = (name) => `${CLASS}/${idOf(name)}`;
const facetKey = (name) => `${rootKey(name)}/facets/main`;

async function open(name) {
  if (objects.has(name)) return objects.get(name);
  if (opening.has(name)) return opening.get(name);
  const p = (async () => {
    if (fenced || draining) return undefined;
    const lease = await bucket.ownership.tryAcquire(rootKey(name));
    if (!lease) return undefined;
    const t0 = Date.now();
    const root = openDb(await bucket.durability.load(rootKey(name)));
    const facet = openDb(await bucket.durability.load(facetKey(name)));
    root.exec(
      "create table if not exists registry(key text primary key, created int);" +
        "create table if not exists alarm(id int primary key, at int)",
    );
    facet.exec(
      "create table if not exists log(seq integer primary key autoincrement, value text);" +
        "create table if not exists applied(call text primary key, result text);" +
        "create table if not exists kv(k text primary key, v int)",
    );
    const o = {
      name,
      lease,
      root,
      facet,
      state: "active",
      chain: Promise.resolve(),
      timer: undefined,
      openedMs: Date.now() - t0,
      epoch: lease.epoch,
    };
    o.released = new Promise((r) => (o.markReleased = r));
    o.lost = (why) => {
      if (objects.get(name) !== o) return;
      objects.delete(name);
      clearTimeout(o.timer);
      o.state = "lost";
      o.lostWhy = why;
      o.markReleased();
      emit({ type: "moved", name, reason: `lost: ${why?.message ?? why}` });
    };
    lease.lost.addEventListener("abort", () => o.lost(lease.lost.reason), { once: true });
    objects.set(name, o);
    scheduleAlarm(o);
    log(`opened ${name} epoch ${lease.epoch} in ${o.openedMs} ms`);
    return o;
  })().finally(() => opening.delete(name));
  opening.set(name, p);
  return p;
}

const commit = async (o, which) => {
  if (fenced) throw Object.assign(new Error("node fenced"), { retry: true });
  const key = which === "root" ? rootKey(o.name) : facetKey(o.name);
  await bucket.durability.committed(key, { image: imageOf(which === "root" ? o.root : o.facet) });
};

function scheduleAlarm(o) {
  clearTimeout(o.timer);
  const at = o.root.selectValue("select at from alarm where id = 1");
  if (at == null) return;
  o.timer = setTimeout(() => run(o, { method: "alarm" }).catch((e) => log(`alarm: ${e.message}`)), Math.max(0, at - Date.now()));
}

/** One call, in the object's order (its input gate); a write answers once it is durable. */
function run(o, call) {
  const p = o.chain.then(async () => {
    if (o.state === "lost") throw Object.assign(new Error(`${o.name}: lost`), { retry: true });
    const { method, args = [], callId } = call;
    const f = o.facet;
    switch (method) {
      case "read":
        return {
          count: f.selectValue("select v from kv where k = 'count'") ?? 0,
          alarms: f.selectValue("select v from kv where k = 'alarms'") ?? 0,
          log: f.selectValues("select value from log order by seq"),
          keys: o.root.selectValues("select key from registry order by key"),
          alarmAt: o.root.selectValue("select at from alarm where id = 1") ?? null,
          epoch: o.epoch,
        };
      case "append": {
        // idempotent by call id: the result is stored in the same transaction as the effect
        if (callId) {
          const done = f.selectValue("select result from applied where call = ?", [callId]);
          if (done != null) return { ...JSON.parse(done), duplicate: true };
        }
        f.exec("begin");
        f.exec("insert into log(value) values (?)", { bind: [String(args[0])] });
        f.exec("insert into kv values ('count', 1) on conflict(k) do update set v = v + 1");
        const result = { count: f.selectValue("select v from kv where k = 'count'") };
        if (callId) f.exec("insert into applied values (?, ?)", { bind: [callId, JSON.stringify(result)] });
        f.exec("commit");
        await commit(o, "facet");
        return result;
      }
      case "key": {
        o.root.exec("insert or ignore into registry values (?, ?)", { bind: [String(args[0]), Date.now()] });
        await commit(o, "root");
        return { keys: o.root.selectValues("select key from registry order by key") };
      }
      case "arm": {
        const at = Date.now() + Number(args[0]);
        o.root.exec("insert into alarm values (1, ?) on conflict(id) do update set at = excluded.at", { bind: [at] });
        // indexed before the commit is acknowledged (workerd's rule: early or stale, never late)
        await bucket.durability.publishWake(rootKey(o.name), { epoch: o.epoch, sequence: 0, at, name: o.name });
        await commit(o, "root");
        scheduleAlarm(o);
        return { at };
      }
      case "alarm": {
        const at = o.root.selectValue("select at from alarm where id = 1");
        if (at == null || at > Date.now()) return { fired: false };
        f.exec("insert into kv values ('alarms', 1) on conflict(k) do update set v = v + 1");
        f.exec("insert into log(value) values (?)", { bind: [`alarm@${NODE}+${Date.now() - at}ms`] });
        await commit(o, "facet");
        o.root.exec("delete from alarm where id = 1");
        await commit(o, "root");
        await bucket.durability.publishWake(rootKey(o.name), { epoch: o.epoch, sequence: 0, at: null, name: o.name });
        log(`alarm of ${o.name} fired ${Date.now() - at} ms after it was due`);
        return { fired: true, lateMs: Date.now() - at };
      }
      case "wake":
        return { awake: true };
      default:
        throw new Error(`no method ${method}`);
    }
  });
  o.chain = p.catch(() => {});
  return p;
}

// ---- draining ------------------------------------------------------------------------------------
async function drain(o, why) {
  if (o.state !== "active") return;
  o.state = "draining";
  const t0 = Date.now();
  await o.chain; // calls in flight finish
  clearTimeout(o.timer);
  if (objects.get(o.name) === o) objects.delete(o.name);
  await o.lease.release().catch((e) => log(`release ${o.name}: ${e.message}`));
  o.root.close();
  o.facet.close();
  o.state = "released";
  o.markReleased();
  const to = target(o.name);
  emit({ type: "moved", name: o.name, to, reason: why, ms: Date.now() - t0 });
  // the instance continues on its target at once (its alarm rescheduled there), not on the next call
  handle({ name: o.name, method: "wake" }, 0).catch(() => {});
}
let rebalancing = Promise.resolve();
function rebalance() {
  rebalancing = rebalancing.then(async () => {
    const moving = [...objects.values()].filter((o) => o.state === "active" && target(o.name) !== NODE);
    // a few at a time: the calls of those still here keep flowing
    for (let i = 0; i < moving.length; i += 8)
      await Promise.all(moving.slice(i, i + 8).map((o) => drain(o, "rebalance")));
  });
  return rebalancing;
}

// ---- routing ---------------------------------------------------------------------------------------
const unreachable = (detail) =>
  Object.assign(new Error(`The Durable Object owner is currently unreachable (${detail})`), { retry: true });

async function forward(node, address, call, hops) {
  let res;
  try {
    res = await fetch(`http://${address}/call`, {
      method: "POST",
      headers: { "x-hops": String(hops) },
      body: JSON.stringify(call),
      signal: AbortSignal.timeout(Number(process.env.FORWARD_TIMEOUT_MS ?? 5000)),
    });
  } catch (e) {
    if (e.name !== "TimeoutError") peerDown(node, `forward failed: ${e.cause?.code ?? e.message}`, true);
    throw unreachable(`${node}: ${e.cause?.code ?? e.name}`);
  }
  const body = await res.json();
  if (body.error) throw Object.assign(new Error(body.error), { retry: body.retry, node: body.node });
  return body;
}

async function handle(call, hops) {
  const { name } = call;
  for (;;) {
    const o = objects.get(name);
    if (o?.state === "active") return { value: await run(o, call), node: NODE };
    if (o) {
      await o.released; // draining: wait for the hand-over, then route
      continue;
    }
    break;
  }
  if (fenced) throw unreachable(`${NODE} is fenced`);
  const t = target(name);
  if (t && t !== NODE && hops < 4) {
    const m = members.get(t);
    if (m)
      try {
        return await forward(t, m.address, call, hops + 1);
      } catch (e) {
        // the target's connection failed: it is a suspect now (peerDown), route again once
        if (!e.retry || !suspects.has(t)) throw e;
        await scan().catch(() => {});
        return handle(call, hops + 1);
      }
  }
  const o = await open(name);
  if (o) return handle(call, hops);
  // another node leads it: its owner (a draining one serves until it hands it over)
  const at = await bucket.locate(rootKey(name));
  if (at && hops < 4 && !suspects.has(at.node)) return forward(at.node, at.address, call, hops + 1);
  throw unreachable(at ? `${at.node} looks dead, its lease runs until it expires` : "no owner");
}

// ---- alarms: an alarm due while no node owned its object ------------------------------------------
async function alarmRound() {
  if (fenced || closing) return;
  const hints = await bucket.durability.wakes([CLASS]).catch((e) => (log(`wakes: ${e.message}`), []));
  for (const h of hints) {
    if (h.at > Date.now() || !h.name) continue;
    handle({ name: h.name, method: "alarm" }, 0).catch(() => {});
  }
}

// ---- HTTP ------------------------------------------------------------------------------------------
let closing = false;
const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${ADDRESS}`);
  if (url.pathname === "/events") {
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    res.flushHeaders();
    listeners.add(res);
    res.write(`${JSON.stringify({ type: "hello", from: NODE, serving })}\n`);
    req.on("close", () => listeners.delete(res));
    return;
  }
  let body = "";
  for await (const c of req) body += c;
  const reply = (status, v) => {
    res.writeHead(status, { "content-type": "application/json", "x-node": NODE });
    res.end(JSON.stringify(v));
  };
  try {
    if (url.pathname === "/call") {
      const call = JSON.parse(body);
      return reply(200, await handle(call, Number(req.headers["x-hops"] ?? 0)));
    }
    if (url.pathname === "/admin/owned")
      return reply(200, {
        node: NODE,
        serving,
        fenced,
        owned: [...objects.values()].filter((o) => o.state === "active").map((o) => o.name),
      });
    if (url.pathname === "/admin/target") return reply(200, { target: target(url.searchParams.get("name")) });
    reply(404, { error: "not found" });
  } catch (e) {
    reply(200, { error: String(e.message ?? e), retry: !!e.retry, node: NODE });
  }
});

/** A clean leave: drain every object (each released once its calls finish), then the lease. */
async function leave() {
  if (draining) return;
  draining = true;
  const t0 = Date.now();
  await store.put(placementKey, enc.encode(JSON.stringify({ node: NODE, weight: WEIGHT, draining: true }))).catch(() => {});
  emit({ type: "draining", node: NODE });
  serving = serving.filter((n) => n !== NODE);
  await rebalance();
  log(`drained in ${Date.now() - t0} ms`);
  closing = true;
  await bucket.close();
  await store.delete(placementKey).catch(() => {});
  emit({ type: "left", node: NODE });
  for (const res of listeners) res.end();
  server.close();
  process.exit(0);
}
process.on("SIGTERM", () => void leave());

// listening before the record says this node is live: a peer that finds the record connects at once
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
await store.put(placementKey, enc.encode(JSON.stringify({ node: NODE, weight: WEIGHT, draining: false })));
await bucket.durability.wakes([CLASS]); // writes this node's record
await scan();
setInterval(() => scan().catch((e) => log(`scan: ${e.message}`)), SCAN_MS).unref();
setInterval(() => void alarmRound(), 1000).unref();
log(`up: ttl ${TTL} ms, weight ${WEIGHT}, fast ${FAST}, fence on silence ${FENCE_ON_SILENCE}`);
process.stdout.write("READY\n");
