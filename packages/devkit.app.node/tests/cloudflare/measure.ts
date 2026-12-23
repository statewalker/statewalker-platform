// The one-Worker deployment, measured (statewalker/statewalker-root#984; ADR
// generic-fragment-do-and-run-time-loaded-code): what no local host shows. One application runtime
// with no fragment compiled into its host installs a fragment and upgrades it while it runs, and
// the script times what each step costs.
//
//   node tests/cloudflare/measure.ts local [--quick]
//        the same Worker under `wrangler dev`: checks the script and the Worker, no account
//        (`cloudflare`, the name of CI's host, is `local --quick`)
//   node tests/cloudflare/measure.ts https://<worker>.workers.dev [--quick]
//        the deployment (wizard.sh runs this), with the key of secrets.json (secrets.ts)
//
// `--quick` leaves out what waits for objects to go idle, and the larger loads. It writes
// results/<time>.json and .md (the table for the research note); neither names the account, the
// address or the key. Exits 1 when a check fails; a limit met is a result, not a failure.
//
// Times are the Worker's own (`x-worker-ms`, src/hosts/entry-workerd.ts), so the network between
// this machine and Cloudflare is not in them; a Worker's clock moves only on I/O, which every
// measured call does.

import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { StoredArchive } from "@statewalker/core.host";
import { runOnHost } from "@statewalker/devkit.app.node/hosts";
import { app, buildProbe, PROBE, renamed, root, runtimeOnly } from "./build.ts";
import { measuredApp } from "./catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: JSON replies
type Json = any;
type Fetch = (request: Request) => Promise<Response>;

const ci = process.argv[2] === "cloudflare";
const target = ci ? "local" : (process.argv[2] ?? "local");
const quick = ci || process.argv.includes("--quick");
const key: string =
  target === "local"
    ? "local"
    : JSON.parse(readFileSync(new URL("./secrets.json", import.meta.url), "utf8")).MEASURE_KEY;
/** This run's names: no object and no code of an earlier run is warm. */
const run = randomBytes(4).toString("hex");
const RT = `alice/measured-${run}`;
/** The measured fragment's id in this run: a kept deployment's store has the earlier ones. */
const FRAGMENT = `${PROBE}-${run}`;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const quantile = (xs: number[], q: number) =>
  [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * q))] ?? 0;
const stats = (xs: number[]) => ({
  n: xs.length,
  p50: quantile(xs, 0.5),
  p95: quantile(xs, 0.95),
  max: Math.max(...xs),
});

const checks: { check: string; ok: boolean; got?: unknown }[] = [];
const check = (name: string, ok: boolean, got?: unknown) => {
  checks.push({ check: name, ok, ...(ok ? {} : { got }) });
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `: ${JSON.stringify(got)}`}`);
};
const results: Record<string, Json> = {};
const record = (name: string, value: Json) => {
  results[name] = value;
  console.log(`     ${name}: ${JSON.stringify(value)}`);
};
/** Runs a part; what it throws is recorded, and the next parts still run. */
const part = async (name: string, body: () => Promise<void>) => {
  console.log(`\n${name}`);
  await body().catch((e: Error) => check(name, false, e.message));
};

async function measure(send: Fetch, where: string) {
  const keyed = async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set("x-measure-key", key);
    const t = performance.now();
    const res = await send(new Request(`http://local${path}`, { ...init, headers }));
    const text = await res.text();
    let body: Json;
    try {
      body = JSON.parse(text);
    } catch {
      body = { error: { message: `${res.status} ${text.slice(0, 200)}` } };
    }
    return { body, ms: Number(res.headers.get("x-worker-ms")), total: performance.now() - t };
  };
  let token = "";
  /** A call of the platform's edge: its value and the Worker's time. */
  const timed = async (path: string, body: unknown) => {
    const r = await keyed(path, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (r.body.error) throw new Error(r.body.error.message ?? JSON.stringify(r.body.error));
    return { value: r.body.value as Json, ms: r.ms };
  };
  const apiOf = (runtime: string) => (method: string, args: unknown[]) =>
    timed(`/runtimes/${runtime}/api/${method}`, { args });
  const api = apiOf(RT);
  const callOf =
    (runtime: string, id: string, instance?: string) =>
    (method: string, ...args: unknown[]) =>
      apiOf(runtime)("run", [
        `${id}/call`,
        { method, args, ...(instance ? { key: instance } : {}) },
      ]);
  const call = callOf(RT, FRAGMENT);
  const on = (instance: string) => callOf(RT, FRAGMENT, instance);
  /** The debug routes: what a supervising object loaded. */
  const inspect = async (kind: string, name: string, method: string) =>
    (await timed(`/debug/${kind}/${method}`, { name, args: [] })).value;

  // a new deployment takes some seconds to answer at its address
  for (
    let i = 0;
    (await keyed("/measure/ping").catch(() => undefined))?.body.colo === undefined;
    i++
  ) {
    if (i === 60) throw new Error("The Worker does not answer with this key");
    await wait(2_000);
  }

  const [v1, v2] = (await Promise.all([buildProbe("v1"), buildProbe("v2")])).map((a) =>
    renamed(a, FRAGMENT),
  ) as [StoredArchive, StoredArchive];

  await part("The Worker answers only with its key", async () => {
    const bare = await send(new Request("http://local/.well-known/host.json"));
    check("a request without the key is a 404", bare.status === 404, bare.status);
    const pings: number[] = [];
    let colo = null;
    for (let i = 0; i < 10; i++) {
      const r = await keyed("/measure/ping");
      pings.push(Math.round(r.total));
      colo = r.body.colo;
    }
    record("network round trip, ms", { ...stats(pings), colo });
    token = (
      await keyed("/auth/dev-login", { method: "POST", body: JSON.stringify({ user: "alice" }) })
    ).body.token;
  });

  await part("Install into a running runtime", async () => {
    const created = await api("create", [{ id: RT, owner: "alice", application: measuredApp.id }]);
    record("create a runtime (its first dynamic worker), ms", created.ms);
    await api("uploadArchive", [v1]);
    record("install (the runtime starts on new code), ms", (await api("install", [FRAGMENT])).ms);
    const first = await call("version");
    record("first call (new pair, new code), ms", first.ms);
    check("the installed fragment answers", first.value === "v1", first.value);
    await call("inc");
    const runtime = await inspect("runtime", RT, "supervision");
    const instance = (await inspect("fragment", `${RT}/${FRAGMENT}`, "stats")).loaded;
    check(
      "one dynamic worker per object",
      runtime.workers.length === 1 && instance.workers.length === 1,
      { runtime, instance },
    );
  });

  await part("Warm calls", async () => {
    const times: number[] = [];
    for (let i = 0; i < (quick ? 20 : 100); i++) times.push((await call("get")).ms);
    record("warm call, ms", stats(times));
  });

  await part("A new pair, its code known", async () => {
    const times: number[] = [];
    for (let i = 0; i < (quick ? 5 : 20); i++) times.push((await on(`k${i}`)("inc")).ms);
    record("new pair, same code, ms", stats(times));
  });

  const N = quick ? 16 : 30;
  await part(`A new pair, new code (${N} fragments)`, async () => {
    const ids = Array.from({ length: N }, (_, i) => `${FRAGMENT}-${i}`);
    for (const id of ids) await api("uploadArchive", [renamed(v1, id)]);
    record(`install ${N} fragments as one change, ms`, (await api("install", [ids])).ms);
    const times: number[] = [];
    for (const id of ids.slice(0, N - 11)) times.push((await callOf(RT, id)("version")).ms);
    record("new pair, new code, ms", stats(times));
    // one object each: 11 or more dynamic workers in flight behind ONE runtime object
    const held = await Promise.allSettled(ids.map((id) => callOf(RT, id)("hold", 1_000)));
    const refused = held.find((h) => h.status === "rejected") as PromiseRejectedResult | undefined;
    record(`${N} fragments of one runtime in flight at once`, {
      answered: held.filter((h) => h.status === "fulfilled").length,
      error: refused ? String(refused.reason?.message) : null,
    });
    check(`${N} fragments of one runtime answer at once`, !refused, refused?.reason?.message);
  });

  await part("The limits, by breaking the rule", async () => {
    // Cloudflare documents 10 distinct dynamic workers in flight per object, 4 per request
    for (const [from, ks] of [
      ["object", [10, 11]],
      ["request", [4, 5]],
    ] as const)
      for (const k of ks) {
        const r = await keyed(`/measure/in-flight?from=${from}&k=${k}&run=${run}${from}${k}`);
        record(`${k} dynamic workers in flight from one ${from}`, r.body);
      }
    for (const k of [4, 10, 11])
      record(
        `${k} sandboxes at once from one fragment (ctx.loader)`,
        (await call("sandboxes", k)).value,
      );
  });

  await part("The alarm, through the supervisor", async () => {
    await call("arm", 3_000);
    let late: number | null = null;
    for (let i = 0; i < 60 && late === null; i++) {
      await wait(500);
      late = (await call("late")).value;
    }
    record("alarm lateness, ms", late);
    check("an alarm armed in the facet fires", late !== null, late);
  });

  await part("Upgrade while it runs", async () => {
    await call("startNap", `nap-${run}`, 15_000);
    let one = false;
    for (let i = 0; i < 20 && !one; i++) {
      await wait(500);
      one = (await call("nap", `nap-${run}`)).value.status !== "queued";
    }
    const before = (await call("get")).value;
    await api("uploadArchive", [v2]);
    record(
      "upgrade (the runtime starts on new code), ms",
      (await api("upgradeFragment", [FRAGMENT])).ms,
    );
    const first = await call("version");
    record("first call after an upgrade, ms", first.ms);
    check("the upgraded fragment runs its new code", first.value === "v2", first.value);
    const after = (await call("get")).value;
    check("its data stays", before === 1 && after === 1, { before, after });
    const t = Date.now();
    await call("startNap", `nap2-${run}`, 100);
    const ended = async (id: string) => {
      for (let i = 0; i < 120; i++) {
        const s = (await call("nap", id)).value;
        if (s.status === "complete" || s.status === "errored") return s;
        await wait(500);
      }
      return { status: "still running after 60 s" };
    };
    const next = await ended(`nap2-${run}`);
    record("a Workflow of two steps and a 100 ms sleep, start to end, ms", Date.now() - t);
    check(
      "a Workflow started after the upgrade runs the new code",
      next.output?.one === "v2" && next.output?.two === "v2",
      next,
    );
    const old = await ended(`nap-${run}`);
    check(
      "one that crossed the upgrade finishes on the code it started with",
      old.output?.one === "v1" && old.output?.two === "v1",
      old,
    );
  });

  await part("Archive sizes the store takes", async () => {
    // each archive is one value of the store's object
    const sizes: Record<string, string> = {};
    for (const mb of quick ? [1, 3] : [1, 1.9, 3, 7, 9]) {
      const big = runtimeOnly(v1, `${FRAGMENT}-big`);
      const file = big.manifest.halves.runtime.file;
      const padded: StoredArchive = {
        ...big,
        files: { [file]: `${big.files[file]}// ${"x".repeat(mb * 1024 * 1024)}` },
      };
      sizes[`${mb} MB`] = await api("uploadArchive", [
        // renamed hashes the padded module anew
        renamed(padded, `${FRAGMENT}-big${String(mb).replace(".", "-")}`),
      ]).then(
        () => "stored",
        (e: Error) => e.message,
      );
    }
    record("archive upload", sizes);
  });

  await part("Fragments in one runtime", async () => {
    // every runtime half in the runtime's one dynamic worker, in an isolate of 128 MB
    const loads: Record<string, unknown> = {};
    let uploaded = 0;
    for (const n of quick ? [25] : [100, 250, 500]) {
      const runtime = `alice/many-${run}-${n}`;
      const many = apiOf(runtime);
      const id = (i: number) => `org.example.many-${run}-${i}`;
      const upload = async () => {
        while (uploaded < n) await many("uploadArchive", [runtimeOnly(v1, id(uploaded++))]);
      };
      try {
        await many("create", [{ id: runtime, owner: "alice", application: measuredApp.id }]);
        await Promise.all(Array.from({ length: 4 }, upload));
        const installed = await many("install", [Array.from({ length: n }, (_, i) => id(i))]);
        const { fragments } = (await many("describe", [])).value;
        loads[n] = { installMs: installed.ms, installed: fragments.length };
      } catch (e) {
        loads[n] = { error: (e as Error).message };
        break;
      }
    }
    record("fragments installed in one runtime", loads);
  });

  if (!quick)
    await part("After the objects went idle (about 5 minutes)", async () => {
      const wakesOf = async () =>
        (await inspect("fragment", `${RT}/${FRAGMENT}:idle`, "stats")).wakes;
      const idle = on("idle");
      await idle("arm", 150_000);
      const before = await wakesOf();
      await wait(180_000); // no call: the object may leave memory before its alarm
      const late = (await idle("late")).value;
      check("an alarm fires on an object nobody calls", late !== null, late);
      record("alarm lateness after 150 s without a call, ms", {
        late,
        // counted before this look: a wake for the alarm, and maybe one for the call above
        woken: (await wakesOf()) - before,
      });
      const cold: number[] = [];
      await wait(120_000);
      cold.push((await call("get")).ms); // the runtime and its fragment, both idle
      record("first call after 120 s idle (runtime and fragment), ms", cold[0]);
    });

  const failed = checks.filter((c) => !c.ok);
  const at = new Date().toISOString();
  const out = join(root, "results");
  mkdirSync(out, { recursive: true });
  const name = join(out, `${at.replace(/[:.]/g, "-")}-${where}`);
  writeFileSync(
    `${name}.json`,
    `${JSON.stringify({ at, where, quick, checks, results }, null, 2)}\n`,
  );
  const cell = (v: unknown) =>
    (typeof v === "object" ? JSON.stringify(v) : String(v)).replaceAll("|", "\\|");
  writeFileSync(
    `${name}.md`,
    [
      `One Worker on ${where}, ${at}${quick ? " (quick)" : ""}`,
      "",
      "| measured | result |",
      "|---|---|",
      ...Object.entries(results).map(([k, v]) => `| ${k} | ${cell(v)} |`),
      "",
      ...checks.map(
        (c) => `- ${c.ok ? "ok" : "**FAILED**"}: ${c.check}${c.ok ? "" : `: ${cell(c.got)}`}`,
      ),
      "",
    ].join("\n"),
  );
  console.log(`\n${checks.length - failed.length} of ${checks.length} checks passed\n${name}.md`);
  if (failed.length) process.exitCode = 1;
}

if (target === "local") {
  // `wrangler dev` reads the secret beside the Worker's configuration
  const { buildCloudflare } = app;
  await runOnHost(
    {
      ...app,
      buildCloudflare: async (prefix, options) => {
        const built = await buildCloudflare(prefix, options);
        writeFileSync(join(built.folders[0] as string, ".dev.vars"), `MEASURE_KEY=${key}\n`);
        return built;
      },
    },
    "cloudflare",
    async (run) => measure((run.edge as { fetch: Fetch }).fetch, "wrangler-dev"),
  );
} else {
  const origin = new URL(target).origin;
  if (!origin.startsWith("https://")) throw new Error(`Not an https address: ${origin}`);
  await measure(
    (request) => fetch(request.url.replace("http://local", origin), request),
    "cloudflare",
  );
}
