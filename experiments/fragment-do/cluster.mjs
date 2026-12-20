// PROTOTYPE (statewalker/statewalker-root#974): the generic Worker on a CLUSTER of nodes that
// share one RustFS (S3) bucket, to see how the fragments' objects and their code spread over the
// nodes. workerd's cluster mode (`workerd serve --cluster-addr`, experimental) and CellB's node of a
// workerd cluster (`cellb serve --format workerd`) keep the objects in the bucket and route each
// call to the node that owns the object; the bucket is the coordination (ownership leases).
//
//   node build.mjs && node cluster.mjs <workerd|cellb|mixed|cellb-browser> [--nodes 3] [--tabs 2]
//                                     [--pairs 300] [--codes 60]
//
// Modes: workerd (workerd nodes), cellb (CellB on Node), mixed (workerd and CellB alternating),
// cellb-browser (CellB on Node, plus --tabs Chromium tabs as nodes: CellB in each tab's worker,
// its cells in the same bucket through the page server's /s3 proxy, its calls to and from the
// other nodes through the page server's relay, /cluster).
//
// Every node runs the same Worker with its own NODE_ID; each object's supervision answers the node
// it runs on. The load goes round-robin over the nodes' HTTP ports. Steps: install and call the
// fragment through every node; N keyed pairs of one code; M pairs of M codes; where each object
// runs and each node's memory; then one node stops (SIGTERM: it hands its objects over) and every
// pair is called again: the counters are kept and the objects move.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { hex } from "@statewalker/core.access";
import { workerdConfig } from "@statewalker/core.host.workerd";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { ID, v1, variant } from "./archives.mjs";
import { OBJECTS, treeMemory } from "./hosts/hosts.mjs";

const mode = process.argv[2] ?? "workerd";
const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : d;
};
const NODES = arg("nodes", mode === "cellb-browser" ? 4 : 3);
const TABS = mode === "cellb-browser" ? arg("tabs", 2) : 0;
const PAIRS = arg("pairs", 300);
const CODES = arg("codes", 60);
// CellB nodes' lease (cellb serve --lease-ttl; workerd's is a constant 20 s): #978's baseline
const LEASE_TTL = arg("lease-ttl", 0);
const root = import.meta.dirname;
const dist = join(root, "dist");
const base = join(root, ".data", `cluster-${mode}`);
const require = createRequire(import.meta.url);
const RUNTIME = "alice/demo";
const mb = (b) => Math.round(b / 2 ** 20);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = [];
const log = (s) => {
  console.log(s);
  out.push(s);
};

// ---- RustFS: the shared bucket --------------------------------------------------------------------

const S3 = { endpoint: "http://127.0.0.1:9200", key: "rustfsadmin", secret: "rustfssecret" };
async function rustfs() {
  const up = () =>
    fetch(`${S3.endpoint}/health`).then(
      (r) => r.ok,
      () => false,
    );
  if (!(await up())) {
    const bin = process.env.RUSTFS_BIN ?? join(root, ".data/rustfs/rustfs");
    if (!existsSync(bin)) {
      mkdirSync(dirname(bin), { recursive: true });
      execFileSync("sh", [
        "-c",
        `curl -fsSL -o ${dirname(bin)}/rustfs.zip https://github.com/rustfs/rustfs/releases/download/1.0.3/rustfs-linux-x86_64-musl-v1.0.3.zip && cd ${dirname(bin)} && unzip -q -o rustfs.zip rustfs && chmod +x rustfs`,
      ]);
    }
    const data = join(root, ".data/rustfs/data");
    rmSync(data, { recursive: true, force: true });
    mkdirSync(data, { recursive: true });
    const p = spawn(bin, ["server", "--address", "127.0.0.1:9200", data], {
      env: { ...process.env, RUSTFS_ACCESS_KEY: S3.key, RUSTFS_SECRET_KEY: S3.secret },
      stdio: "ignore",
      detached: true,
    });
    p.unref();
    for (let i = 0; i < 60 && !(await up()); i++) await sleep(500);
  }
  // the bucket "cells" (curl signs SigV4; 409 when it is there)
  for (let i = 0; i < 60; i++) {
    const code = execFileSync("curl", [
      "-s",
      "-o",
      "/dev/null",
      "-w",
      "%{http_code}",
      "--aws-sigv4",
      "aws:amz:us-east-1:s3",
      "--user",
      `${S3.key}:${S3.secret}`,
      "-X",
      "PUT",
      `${S3.endpoint}/cells`,
    ]).toString();
    if (code === "200" || code === "409") return;
    await sleep(500);
  }
  throw new Error("RustFS: the bucket was not created");
}

// ---- the nodes ------------------------------------------------------------------------------------

const keys = generateKeypair();
const CLUSTER_KEY = randomBytes(32).toString("hex");
const BUCKET = `s3://cells/${mode}-${Date.now()}`;
const kindOf = (i) =>
  mode === "mixed"
    ? i % 2
      ? "cellb"
      : "workerd"
    : mode === "cellb-browser"
      ? i < NODES - TABS
        ? "cellb"
        : "browser"
      : mode;
const workerdBin = require("workerd").default;
const cellbBin = resolve(root, "node_modules/@statewalker/cellb/bin/cellb.mjs");

// ---- browser nodes: one page server (files, /s3 proxy to RustFS, /cluster relay), one Chromium ----

const PAGE = 8831;
let pageServer;
let chromium;
let context;
async function pages() {
  if (context) return context;
  const web = join(dist, "web");
  const MIME = {
    ".js": "text/javascript",
    ".html": "text/html",
    ".json": "application/json",
    ".wasm": "application/wasm",
  };
  writeFileSync(
    join(web, "wrangler.json"),
    JSON.stringify(
      wranglerOf({
        AUTH_PUBLIC_KEY: hex(keys.publicKey),
        AUTH_SECRET_KEY: hex(keys.secretKey),
        AUTH_DEV: "1",
        DEBUG_API: "1",
      }),
    ),
  );
  pageServer = createServer((req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${PAGE}`);
    if (url.pathname.startsWith("/s3/") || url.pathname === "/s3") {
      // the tab's S3 requests, signed for the real endpoint (signAs), passed on as they are
      const headers = { ...req.headers };
      delete headers.host;
      delete headers.origin;
      delete headers.referer;
      const up = httpRequest(
        `${S3.endpoint}${url.pathname.slice(3) || "/"}${url.search}`,
        { method: req.method, headers },
        (r) => {
          res.writeHead(r.statusCode, r.headers);
          r.pipe(res);
        },
      );
      up.on("error", (e) => res.writeHead(502).end(String(e)));
      req.pipe(up);
      return;
    }
    const file = join(web, url.pathname);
    if (!file.startsWith(web) || !existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, {
      "content-type": MIME[file.slice(file.lastIndexOf("."))] ?? "application/octet-stream",
    });
    res.end(readFileSync(file));
  });
  const { attachClusterBridge } = await import("@statewalker/cellb/node");
  attachClusterBridge(pageServer);
  await new Promise((r) => pageServer.listen(PAGE, "127.0.0.1", r));
  const pw = await import("playwright-core");
  const exe = "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome";
  chromium = await pw.chromium.launch(existsSync(exe) ? { executablePath: exe } : {});
  context = await chromium.newContext();
  return context;
}

function browserNode(i) {
  const id = `n${i}-browser`;
  const n = { i, id, kind: "browser", stderr: "", exited: null, url: `tab:${id}` };
  n.start = async () => {
    const ctx = await pages();
    n.page = await ctx.newPage();
    n.page.on("console", (m) => {
      if (m.type() === "error") n.stderr = `${n.stderr}${m.text()}\n`.slice(-20000);
    });
    n.page.on("crash", () => {
      n.exited = { signal: "tab crashed" };
    });
    await n.page.goto(`http://127.0.0.1:${PAGE}/cluster.html`);
    const [bucket, ...prefix] = BUCKET.slice("s3://".length).split("/");
    await n.page.evaluate((cfg) => window.node.start(cfg), {
      node: randomBytes(16).toString("hex"),
      nodeId: id,
      key: CLUSTER_KEY,
      vars: {},
      s3: {
        signAs: S3.endpoint,
        bucket,
        prefix: prefix.join("/"),
        region: "us-east-1",
        accessKeyId: S3.key,
        secretAccessKey: S3.secret,
      },
    });
  };
  n.request = (path, method, body) =>
    n.page.evaluate(([p, m, b]) => window.node.request(p, m, b), [path, method, body]);
  n.stop = async (signal = "SIGTERM") => {
    if (!n.page || n.exited) return;
    // SIGTERM: the runtime closes (its cells released to the bucket); SIGKILL: the tab goes
    if (signal === "SIGTERM") await n.page.evaluate(() => window.node.stop()).catch(() => {});
    await n.page.close().catch(() => {});
    n.exited = { signal: signal === "SIGTERM" ? "closed" : "tab closed" };
  };
  // every tab shares Chromium's processes: its memory is shown once, on the first tab
  // (the runner's descendants but the server nodes' processes)
  n.memory = () =>
    i === NODES - TABS && !n.exited
      ? treeMemory(process.pid, false) -
        nodes.filter((o) => o.kind !== "browser").reduce((t, o) => t + o.memory(), 0)
      : 0;
  return n;
}

const wranglerOf = (vars) => ({
  name: "fragment-do",
  main: "worker.js",
  no_bundle: true,
  compatibility_date: "2026-11-01",
  vars,
  durable_objects: { bindings: OBJECTS.map(([name, class_name]) => ({ name, class_name })) },
  migrations: [{ tag: "v1", new_sqlite_classes: OBJECTS.map(([, c]) => c) }],
  worker_loaders: [{ binding: "LOADER" }],
});

function node(i) {
  const kind = kindOf(i);
  if (kind === "browser") return browserNode(i);
  const id = `n${i}-${kind}`;
  const dir = join(base, id);
  mkdirSync(join(dir, "data"), { recursive: true });
  writeFileSync(join(dir, "worker.js"), readFileSync(join(dist, "worker.js")));
  writeFileSync(
    join(dir, "wrangler.json"),
    JSON.stringify({
      name: "fragment-do",
      main: "worker.js",
      no_bundle: true,
      compatibility_date: "2026-11-01",
      vars: {
        AUTH_PUBLIC_KEY: hex(keys.publicKey),
        AUTH_SECRET_KEY: hex(keys.secretKey),
        AUTH_DEV: "1",
        DEBUG_API: "1",
        NODE_ID: id,
      },
      durable_objects: { bindings: OBJECTS.map(([name, class_name]) => ({ name, class_name })) },
      migrations: [{ tag: "v1", new_sqlite_classes: OBJECTS.map(([, c]) => c) }],
      worker_loaders: [{ binding: "LOADER" }],
    }),
  );
  const port = 8821 + i;
  const cport = 7101 + i;
  const env = {
    ...process.env,
    WORKERD_CLUSTER_KEY: CLUSTER_KEY,
    WORKERD_CLUSTER_BUCKET: BUCKET,
    AWS_ENDPOINT_URL: S3.endpoint,
    AWS_REGION: "us-east-1",
    AWS_ACCESS_KEY_ID: S3.key,
    AWS_SECRET_ACCESS_KEY: S3.secret,
    CELLB_ASYNC_HOOKS_OK: "1",
  };
  // workerd: its Cap'n Proto config (its wrangler mode has no worker_loaders), joined with
  // --cluster-addr, which wants the writable disk service named "do-storage"
  let workerdArgs;
  if (kind === "workerd") {
    const { capnp } = workerdConfig({
      name: "fragment-do",
      modules: [{ name: "worker.js", esModule: "worker.js" }],
      compatibilityDate: "2026-11-01",
      address: `127.0.0.1:${port}`,
      data: join(dir, "data"),
      durableObjects: OBJECTS.map(([binding, className]) => ({ binding, className })),
      vars: {
        AUTH_PUBLIC_KEY: hex(keys.publicKey),
        AUTH_SECRET_KEY: hex(keys.secretKey),
        AUTH_DEV: "1",
        DEBUG_API: "1",
        NODE_ID: id,
      },
      loader: true,
    });
    writeFileSync(
      join(dir, "config.capnp"),
      capnp
        .replace('(name = "disk",', '(name = "do-storage",')
        .replace('localDisk = "disk"', 'localDisk = "do-storage"')
        // the service named as the wrangler name: CellB nodes address the Worker by it
        .replace('(name = "app", worker = .app)', '(name = "fragment-do", worker = .app)')
        .replace('service = "app")', 'service = "fragment-do")'),
    );
    workerdArgs = [
      "serve",
      "--experimental",
      join(dir, "config.capnp"),
      "--cluster-addr",
      `127.0.0.1:${cport}`,
    ];
  }
  const [bin, args] =
    kind === "workerd"
      ? [workerdBin, workerdArgs]
      : [
          process.execPath,
          [
            cellbBin,
            "serve",
            dir,
            "--format",
            "workerd",
            "--bucket",
            BUCKET,
            "--endpoint",
            S3.endpoint,
            "--region",
            "us-east-1",
            "--listen",
            `127.0.0.1:${port}`,
            "--internal-listen",
            `127.0.0.1:${cport}`,
            "--node",
            randomBytes(16).toString("hex"),
            "--cluster-key",
            CLUSTER_KEY,
            "--data",
            join(dir, "data"),
            ...(LEASE_TTL ? ["--lease-ttl", String(LEASE_TTL)] : []),
          ],
        ];
  const n = { i, id, kind, port, url: `http://127.0.0.1:${port}`, stderr: "", exited: null };
  n.start = async () => {
    n.exited = null;
    n.proc = spawn(bin, args, { env, stdio: ["ignore", "ignore", "pipe"] });
    n.proc.stderr.on("data", (d) => {
      n.stderr = (n.stderr + d).slice(-20000);
    });
    n.proc.once("exit", (code, signal) => {
      n.exited = { code, signal };
    });
    for (let t = 0; t < 600; t++) {
      if (n.exited)
        throw new Error(`${id} exited ${JSON.stringify(n.exited)}: ${n.stderr.slice(-1500)}`);
      try {
        await fetch(`${n.url}/`);
        return;
      } catch {
        await sleep(100);
      }
    }
    throw new Error(`${id} did not start: ${n.stderr.slice(-1500)}`);
  };
  n.stop = async (signal = "SIGTERM") => {
    if (!n.proc || n.exited) return;
    const gone = new Promise((r) => n.proc.once("exit", r));
    n.proc.kill(signal);
    await Promise.race([gone, sleep(30000)]);
  };
  n.memory = () => (n.proc && !n.exited ? treeMemory(n.proc.pid) : 0);
  return n;
}

// ---- the client over the nodes ----------------------------------------------------------------------

let nodes = [];
let token;
let rr = 0;
const live = () => nodes.filter((n) => !n.exited && !n.stopped);
const pick = (i) => {
  const l = live();
  return l[(i ?? rr++) % l.length];
};
const json = async (res) => {
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  if (res.status !== 200 || body?.error)
    throw new Error(String(body?.error ?? res.status).slice(0, 1500));
  return body;
};
const post = (n, path, body, method = "POST") =>
  n.request
    ? n
        .request(path, method, JSON.stringify(body))
        .then((r) => json({ status: r.status, text: async () => r.text }))
    : fetch(`${n.url}${path}`, {
        method,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(300000),
      }).then(json);
const rt = (n, method, ...args) =>
  post(n, `/api/runtime/${method}?token=${encodeURIComponent(token)}`, {
    name: RUNTIME,
    args,
  }).then((b) => b.value);

/** The items, in batches over the nodes round-robin: totals, latency, first failure. */
async function spread(label, items) {
  const t0 = performance.now();
  const batches = [];
  for (let i = 0; i < items.length; i += 20) batches.push(items.slice(i, i + 20));
  const results = await Promise.all(
    batches.map((b, i) =>
      post(pick(i), "/admin/burst", { runtime: RUNTIME, items: b, concurrency: 16 }).catch((e) => ({
        n: b.length,
        ok: 0,
        failed: b.length,
        firstError: String(e.message).slice(0, 300),
      })),
    ),
  );
  const ok = results.reduce((s, r) => s + r.ok, 0);
  const failed = results.reduce((s, r) => s + r.failed, 0);
  const firstError = results.find((r) => r.firstError)?.firstError ?? null;
  const p50 = results
    .map((r) => r.p50)
    .filter((x) => x != null)
    .sort((a, b) => a - b);
  const r = {
    label,
    n: items.length,
    ok,
    failed,
    seconds: Number(((performance.now() - t0) / 1000).toFixed(2)),
    p50: p50[Math.floor(p50.length / 2)] ?? null,
    p99: Math.max(0, ...results.map((x) => x.p99 ?? 0)),
    firstError,
  };
  log(
    `${label}: ${ok}/${items.length} ok in ${r.seconds} s, batch p50 ${r.p50} ms, p99 ${r.p99} ms${failed ? `; ${failed} failed, first: ${firstError}` : ""}`,
  );
  return r;
}

/** Where each object runs: objects and code ids per node. */
async function where(label, names) {
  const per = {};
  let errors = 0;
  let firstError = null;
  for (let i = 0; i < names.length; i += 100) {
    const r = await post(pick(), "/admin/where", { names: names.slice(i, i + 100) });
    for (const o of r.out) {
      if (o.error) {
        errors++;
        firstError ??= o.error;
        continue;
      }
      per[o.node] ??= { objects: 0, codes: new Set() };
      per[o.node].objects++;
      per[o.node].codes.add(o.code);
    }
  }
  const table = nodes.map((n) => ({
    node: n.id,
    state: n.exited ? `gone ${JSON.stringify(n.exited)}` : n.stopped ? "stopped" : "up",
    objects: per[n.id]?.objects ?? 0,
    codes: per[n.id]?.codes.size ?? 0,
    memoryMB: mb(n.memory()),
  }));
  log(`\n${label}:`);
  log("| node | state | objects | code ids | memory (MB) |");
  log("|---|---|---|---|---|");
  for (const t of table)
    log(`| ${t.node} | ${t.state} | ${t.objects} | ${t.codes} | ${t.memoryMB} |`);
  if (errors) log(`${errors} objects did not answer; first: ${firstError}`);
  return { table, errors, firstError };
}

// ---- the run ------------------------------------------------------------------------------------------

const summary = { mode, nodes: NODES, pairs: PAIRS, codes: CODES, bucket: BUCKET };
log(
  `# FragmentDO on a ${mode} cluster of ${NODES} nodes over RustFS (${new Date().toISOString()})`,
);
try {
  rmSync(base, { recursive: true, force: true });
  await rustfs();
  nodes = Array.from({ length: NODES }, (_, i) => node(i));
  const t0 = performance.now();
  for (const n of nodes) await n.start();
  log(
    `nodes: ${nodes.map((n) => `${n.id} ${n.port ? `:${n.port}` : "(tab)"}`).join(", ")}; all up in ${Math.round(performance.now() - t0)} ms; bucket ${BUCKET}`,
  );

  // 1. through every node
  token = (await post(nodes[0], "/auth/dev-login", { user: "alice" })).token;
  await rt(nodes[0], "create", { id: RUNTIME, owner: "alice", application: "demo" });
  await post(nodes[1 % NODES], "/admin/fragments", v1, "PUT");
  await rt(nodes[2 % NODES], "install", ID);
  const counts = [];
  for (const n of nodes) counts.push((await rt(n, "run", `${ID}/bump`, {})).count);
  log(`the fragment installed, bumped once through each node: counts ${counts.join(", ")}`);
  if (counts.join() !== nodes.map((_, i) => i + 1).join())
    throw new Error("one counter expected across the nodes");
  summary.first = await where("the runtime's fragment, after a call through each node", [
    `${RUNTIME}/${ID}`,
  ]);

  // 2. many pairs, one code
  const pairNames = Array.from({ length: PAIRS }, (_, i) => `${RUNTIME}/${ID}:k${i}`);
  summary.pairs = await spread(
    `${PAIRS} keyed pairs of one code, round-robin over the nodes`,
    Array.from({ length: PAIRS }, (_, i) => ({ fragment: ID, key: `k${i}`, method: "bump" })),
  );

  // 3. many codes
  for (let i = 0; i < CODES; i += 100) {
    await post(
      pick(),
      "/admin/fragments/loose",
      Array.from({ length: Math.min(100, CODES - i) }, (_, j) => variant(i + j)),
    );
  }
  const codeNames = Array.from({ length: CODES }, (_, i) => `${RUNTIME}/${ID}${i}`);
  summary.codes = await spread(
    `${CODES} pairs of ${CODES} codes, round-robin`,
    Array.from({ length: CODES }, (_, i) => ({ fragment: `${ID}${i}`, method: "bump" })),
  );
  summary.placed = await where("where the objects run", [...pairNames, ...codeNames]);

  // 3b. the real path: RUNTIME_FRAGMENTS fragments installed in ONE runtime, each called through
  // its command (the runtime facet's adapter calls its FragmentDO), entering round-robin
  const RF = arg("runtime-fragments", 60);
  try {
    const rfIds = Array.from({ length: RF }, (_, i) => `${ID}${10000 + i}`);
    await post(
      pick(),
      "/admin/fragments/repository",
      rfIds.map((_, i) => variant(10000 + i)),
    );
    // (an install retried while the runtime facet has not yet restarted on the new version)
    const t4 = performance.now();
    let installRetries = 0;
    for (const id of rfIds) {
      for (;;) {
        try {
          await rt(pick(), "install", id);
          break;
        } catch (e) {
          if (!/No fragment or feature/.test(e.message) || performance.now() - t4 > 60000) throw e;
          installRetries++;
          await sleep(500);
        }
      }
    }
    log(
      `\ninstalled ${RF} fragments in ${Math.round(performance.now() - t4)} ms (${installRetries} retries while the runtime had not restarted on the new version)`,
    );
    const t3 = performance.now();
    let rfFailed = 0;
    let rfError = null;
    await Promise.all(
      rfIds.map((id, i) =>
        rt(pick(i), "run", `${id}/bump`, {}).catch((e) => {
          rfFailed++;
          rfError ??= String(e.message).slice(0, 200);
        }),
      ),
    );
    log(
      `\n${RF} fragments installed in one runtime, each called through its command, entering round-robin: ${RF - rfFailed}/${RF} ok in ${Math.round(performance.now() - t3)} ms${rfFailed ? `; first error: ${rfError}` : ""}`,
    );
    const runtimeNode = (
      await post(
        pick(),
        `/admin/supervision?name=${encodeURIComponent(`runtime|${RUNTIME}`)}`,
        undefined,
        "GET",
      ).catch(() => null)
    )?.node;
    log(`the runtime object runs on ${runtimeNode}`);
    summary.runtimeNode = runtimeNode;
    summary.throughRuntime = await where(
      "where one runtime's fragments run (called through the runtime)",
      rfIds.map((id) => `${RUNTIME}/${id}`),
    );
  } catch (e) {
    summary.throughRuntime = { error: String(e.message).slice(0, 300) };
    log(`one runtime's fragments: FAILED: ${summary.throughRuntime.error}`);
  }

  // 4. one node leaves (SIGTERM: it hands its objects to its peers), then every pair again
  const leaving = nodes[NODES - 1];
  const t1 = performance.now();
  await leaving.stop("SIGTERM");
  leaving.stopped = true;
  log(
    `\n${leaving.id} stopped (SIGTERM) in ${Math.round(performance.now() - t1)} ms: ${JSON.stringify(leaving.exited)}`,
  );
  summary.after = await spread(
    "every keyed pair again, on the nodes left",
    Array.from({ length: PAIRS }, (_, i) => ({ fragment: ID, key: `k${i}`, method: "read" })),
  );
  const sample = await post(pick(), "/admin/invoke", {
    runtime: RUNTIME,
    fragment: ID,
    key: "k0",
    method: "read",
  });
  log(`k0 after the move: ${JSON.stringify(sample.value)} (its count was 1)`);
  summary.moved = await where("where the objects run after the node left", [
    ...pairNames,
    ...codeNames,
  ]);

  // 5. a node killed (SIGKILL: no handover), if two are left
  if (live().length >= 2) {
    const killed = live().at(-1);
    await killed.stop("SIGKILL");
    killed.stopped = true;
    log(`\n${killed.id} killed (SIGKILL)`);
    const t2 = performance.now();
    summary.afterKill = await spread(
      "every keyed pair again, after the kill",
      Array.from({ length: PAIRS }, (_, i) => ({ fragment: ID, key: `k${i}`, method: "read" })),
    );
    // until the killed node's leases run out and the survivors take its objects
    let recovered = summary.afterKill.failed === 0;
    while (!recovered && performance.now() - t2 < 90000) {
      await sleep(2000);
      const r = await spread(
        "  retry",
        Array.from({ length: PAIRS }, (_, i) => ({ fragment: ID, key: `k${i}`, method: "read" })),
      );
      recovered = r.failed === 0;
    }
    summary.recoveryMs = recovered ? Math.round(performance.now() - t2) : null;
    log(
      recovered
        ? `every pair answers again ${summary.recoveryMs} ms after the kill`
        : "not recovered within 90 s",
    );
    summary.killed = await where("where the objects run after the kill", pairNames);
  }
  log("\nDONE");
} catch (e) {
  log(`\nRUN FAILED: ${e?.stack ?? e}`);
  for (const n of nodes)
    if (n.stderr) log(`--- ${n.id} stderr (tail) ---\n${n.stderr.slice(-2000)}`);
  process.exitCode = 1;
} finally {
  for (const n of nodes) await n.stop("SIGKILL").catch(() => {});
  await chromium?.close().catch(() => {});
  pageServer?.close();
  const ser = (_k, v) => (v instanceof Set ? [...v] : v);
  const tag = `${mode}${LEASE_TTL ? `-ttl${LEASE_TTL}` : ""}`;
  writeFileSync(join(root, `results/cluster-${tag}.txt`), `${out.join("\n")}\n`);
  writeFileSync(join(root, `results/cluster-${tag}.json`), `${JSON.stringify(summary, ser, 2)}\n`);
}
