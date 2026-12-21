// PROTOTYPE (experiment b): the supervisor Worker on workerd. Builds the vendor map and the
// supervisor (no fragment in either), starts workerd, then uploads hello's archive at run time and
// drives it through the edge: install, greet, restart workerd, upgrade to v2, remove, unload.
//
//   ./run.sh   (builds dist/hello and dist/hello-v2 first), then: node workerd/run.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { socketPort } from "@statewalker/core.app-runtime";
import { hex } from "@statewalker/core.app-runtime/access";
import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { workerdConfig } from "@statewalker/core.host.workerd";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { rolldown } from "rolldown";

const require = createRequire(import.meta.url);
const here = import.meta.dirname;
const dist = resolve(here, "../dist");
const dir = resolve(here, "../.workerd/app");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });

// 1. the static Worker: the edge, the profiles, the supervisors, the store; no fragment
process.chdir(resolve(here, ".."));
await import("./build-vendor.mjs"); // writes dist/vendor.json
const bundle = await rolldown({
  input: join(here, "supervisor.mjs"),
  platform: "neutral",
  external: (id) => /^(node|cloudflare):/.test(id),
  resolve: { alias: { "./vendor.json": join(dist, "vendor.json") } },
});
const { output } = await bundle.generate({ format: "esm", codeSplitting: false });
writeFileSync(join(dir, "worker.js"), output[0].code);
console.log(`supervisor Worker: ${(output[0].code.length / 1024).toFixed(0)} KiB`);

const keys = generateKeypair();
const port = 8803;
const { capnp, args, disks } = workerdConfig({
  name: "dyn",
  modules: [{ name: "worker.js", esModule: "worker.js" }],
  compatibilityDate: "2026-11-01",
  address: `127.0.0.1:${port}`,
  data: join(dir, "data"),
  durableObjects: [
    { binding: "RUNTIME", className: "AppRuntimeDO" },
    { binding: "FRAGMENT", className: "FragmentDO" },
    { binding: "PROFILE", className: "ProfileDO" },
    { binding: "STORE", className: "Store" },
  ],
  vars: {
    AUTH_PUBLIC_KEY: hex(keys.publicKey),
    AUTH_SECRET_KEY: hex(keys.secretKey),
    AUTH_DEV: "1",
    DEBUG_API: "1",
  },
  loader: true,
});
for (const d of disks) mkdirSync(d, { recursive: true });
writeFileSync(join(dir, "config.capnp"), capnp);

// HOST=cellb: the same Worker on CellB on Node (the devkit's cellb-server over a wrangler.json)
const HOST = process.env.HOST ?? "workerd";
const cellbFolder = join(dir, "cellb");
if (HOST === "cellb") {
  mkdirSync(join(cellbFolder, "data"), { recursive: true });
  const objects = [
    ["RUNTIME", "AppRuntimeDO"],
    ["FRAGMENT", "FragmentDO"],
    ["PROFILE", "ProfileDO"],
    ["STORE", "Store"],
  ];
  writeFileSync(
    join(cellbFolder, "wrangler.json"),
    JSON.stringify({
      name: "dyn",
      main: join(dir, "worker.js"),
      compatibility_date: "2026-11-01",
      vars: {
        AUTH_PUBLIC_KEY: hex(keys.publicKey),
        AUTH_SECRET_KEY: hex(keys.secretKey),
        AUTH_DEV: "1",
        DEBUG_API: "1",
      },
      durable_objects: { bindings: objects.map(([name, class_name]) => ({ name, class_name })) },
      migrations: [{ tag: "v1", new_sqlite_classes: objects.map(([, c]) => c) }],
      worker_loaders: [{ binding: "LOADER" }],
    }),
  );
}
const cellbServer = resolve(
  here,
  "../../../packages/devkit.app-shell.node/dist/hosts/cellb-server.js",
);

let proc;
const start = async () => {
  proc =
    HOST === "cellb"
      ? spawn(
          process.execPath,
          [cellbServer, cellbFolder, join(cellbFolder, "data"), String(port)],
          {
            stdio: ["ignore", "ignore", "inherit"],
            env: { ...process.env, CELLB_ASYNC_HOOKS_OK: "1" },
          },
        )
      : spawn(require("workerd").default, args(join(dir, "config.capnp")), {
          stdio: ["ignore", "ignore", "inherit"],
        });
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`http://127.0.0.1:${port}/`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error("workerd did not start");
};
const stop = async () => {
  const gone = new Promise((r) => proc.once("exit", r));
  proc.kill("SIGTERM");
  await gone;
};

const base = `http://127.0.0.1:${port}`;
const json = async (res) => {
  const body = await res.json();
  if (res.status !== 200 || body?.error) throw new Error(body?.error ?? `HTTP ${res.status}`);
  return body;
};
let token;
const login = async () => {
  token = (
    await json(
      await fetch(`${base}/auth/dev-login`, {
        method: "POST",
        body: JSON.stringify({ user: "alice" }),
      }),
    )
  ).token;
};
const runtime = "alice/demo";
const call = async (method, ...a) =>
  (
    await json(
      await fetch(`${base}/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: runtime, args: a }),
      }),
    )
  ).value;
const run = (command, a = {}) => call("run", command, a);
const upload = async (archive) => {
  const manifest = JSON.parse(readFileSync(join(archive, "fragment.json"), "utf8"));
  const code = readFileSync(join(archive, manifest.runtime.file), "utf8");
  return json(
    await fetch(`${base}/admin/fragments`, {
      method: "PUT",
      body: JSON.stringify({ manifest, code }),
    }),
  );
};
const supervision = async (name) =>
  json(await fetch(`${base}/admin/supervision?name=${encodeURIComponent(name)}`));
const step = (s) => console.log(`\n== ${s}`);
const timed = async (label, f) => {
  const t = performance.now();
  const v = await f();
  console.log(`${label}: ${(performance.now() - t).toFixed(0)} ms`);
  return v;
};

await start();
try {
  await login();
  step("a runtime on the supervisor: its core runs in a facet, from the vendor map");
  await timed("create (first facet start)", () =>
    call("create", { id: runtime, owner: "alice", application: "demo" }),
  );
  console.log(
    "fragments:",
    (await call("describe")).fragments?.map?.((f) => f.id ?? f),
  );
  await assert.rejects(call("install", "org.statewalker.hello"), /No fragment or feature/);

  step("upload hello's archive at run time; install it in the running runtime");
  console.log("store:", await upload(resolve(dist, "hello")));
  if (process.env.DEBUG) {
    await call("describe").catch((e) => console.log("describe:", e.message));
    console.log("runtime supervisor:", await supervision(`runtime:${runtime}`));
  }
  await timed("install (facet restarts on the new code)", () =>
    call("install", "org.statewalker.hello"),
  );
  console.log(
    await timed("greet (server half's facet starts)", () =>
      run("org.statewalker.hello/greet", { name: "Ada" }),
    ),
  );
  console.log(
    await timed("greet (warm)", () => run("org.statewalker.hello/greet", { name: "Bob" })),
  );
  console.log("runtime supervisor:", await supervision(`runtime:${runtime}`));
  console.log(
    "hello's instance supervisor:",
    await supervision(`fragment:${runtime}/org.statewalker.hello`),
  );
  await run("org.statewalker.hello/greet-later", { name: "Lin", seconds: 1 }).then(
    (r) => console.log("greet-later:", r),
    (e) => console.log("greet-later refused:", e.message),
  );

  step("the view hub over a WebSocket: edge -> supervisor -> facet");
  const ws = new WebSocket(
    `ws://127.0.0.1:${port}/ws/runtime/${encodeURIComponent(runtime)}?token=${token}`,
  );
  await new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = () => j(new Error("WebSocket refused"));
  });
  const tab = new Subscriber("tab", socketPort(ws));
  console.log(await run("org.statewalker.hello/show"));
  await tab.until(() => tab.model("hello")?.count);
  console.log("the Hello view, in the tab:", tab.model("hello").count);
  await tab.write("hello", "/name", "Grace");
  console.log("its greet button:", await tab.act("hello", "greet"));
  await tab.until(() => tab.model("hello").message === "Hello, Grace!");
  console.log("the view now:", tab.model("hello").message, "/", tab.model("hello").count);
  ws.close();

  step("an alarm set in the facet is kept by its supervisor (facets cannot set alarms)");
  await call("removeRuntime");
  const { alarm } = await supervision(`runtime:${runtime}`);
  console.log("supervisor's alarm:", alarm && new Date(alarm).toISOString());
  assert.ok(alarm > Date.now());
  await call("restoreRuntime");
  console.log("after restore:", (await supervision(`runtime:${runtime}`)).alarm);

  step("restart the host: the facets' databases are on disk; code comes back from the store");
  await stop();
  await start();
  await login();
  console.log(
    await timed("greetings (cold: both facets start)", () =>
      run("org.statewalker.hello/greetings"),
    ),
  );

  step("upgrade: upload v2; the supervisors restart their facets on it, the data stays");
  console.log("store:", await upload(resolve(dist, "hello-v2")));
  console.log(await run("org.statewalker.hello/greet", { name: "Cy" }));
  console.log(
    "hello's instance supervisor:",
    await supervision(`fragment:${runtime}/org.statewalker.hello`),
  );

  step("remove from the runtime, unload from the store");
  console.log("fragments now:", await call("remove", "org.statewalker.hello"));
  console.log(
    "store:",
    await json(
      await fetch(`${base}/admin/fragments?id=org.statewalker.hello`, { method: "DELETE" }),
    ),
  );
  await assert.rejects(call("install", "org.statewalker.hello"), /No fragment or feature/);

  step("upload and install again: the kept instance has its count");
  await upload(resolve(dist, "hello-v2"));
  await call("install", "org.statewalker.hello");
  console.log(await run("org.statewalker.hello/greetings"));
  console.log("\nOK");
} finally {
  await stop();
}
