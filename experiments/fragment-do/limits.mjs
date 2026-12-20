// PROTOTYPE (statewalker/statewalker-root#974): the limits of one host. How many FragmentDO+facet
// pairs it starts, and what each costs: time to start, memory, latency, and the first failure
// and how it showed. Steps up to 10,000 pairs; the first failure is recorded at the exact pair
// (the burst reports the index of the first call that failed), so no bisecting is needed.
//
//   node build.mjs && node limits.mjs <workerd|cellb|browser> [--max 10000] [--max-codes N] [--cap-gb 11]
//
// The runner kills the host when its processes pass `--cap-gb` of memory (PSS), so the container
// (15 GB here) survives: such a stop is recorded as "runner's memory cap", not as the host's limit.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ID, v1, variant } from "./archives.mjs";
import { client, openHost } from "./hosts/hosts.mjs";

const kind = process.argv[2] ?? "workerd";
// --dw: the same series on plain Dynamic Workers (no Durable Object, no facet; worker/supervisor.mjs)
const DW = process.argv.includes("--dw");
const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : d;
};
const MAX = arg("max", 10000);
const CAP = arg("cap-gb", 11) * 2 ** 30;
// --only one,codes,fanout: run only these parts (cold start and CPU run with "one")
const ONLY = (() => {
  const i = process.argv.indexOf("--only");
  return new Set(i > 0 ? process.argv[i + 1].split(",") : ["one", "codes", "fanout"]);
})();
// the issue's steps, and more between them to see the curve near a breaking point
const ALL_STEPS = [10, 100, 250, 500, 1000, 2500, 5000, 7500, 10000];
const STEPS = ALL_STEPS.filter((n) => n <= MAX);
// --max-codes: a lower top for the many-codes series (to measure its eviction under the cap)
const CODE_STEPS = ALL_STEPS.filter((n) => n <= arg("max-codes", MAX));
const CONCURRENCY = 32;
const BATCH = 250; // calls per request to the host's burst route
const REQUEST_TIMEOUT = 180_000;
const RUNTIME = "alice/demo";
const mb = (b) => Math.round(b / 2 ** 20);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = [];
const log = (s) => {
  console.log(s);
  out.push(s);
};
const summary = { host: kind, date: new Date().toISOString(), cap: mb(CAP) };

// ---- a host with a watchdog ---------------------------------------------------------------------

let host;
let api;
let peak = 0;
let capped = false;
const watchdog = setInterval(async () => {
  if (!host?.alive()) return;
  const m = host.memory();
  peak = Math.max(peak, m);
  if (m > CAP && !capped) {
    capped = true;
    log(
      `!! runner's memory cap: the host's processes hold ${mb(m)} MB > ${mb(CAP)} MB; killing it`,
    );
    await host.kill?.();
  }
}, 500);

const timeout = (p, ms, what) =>
  Promise.race([
    p,
    // unref: a pending timer must not keep the runner alive once the run is over
    new Promise((_, j) =>
      setTimeout(() => j(new Error(`timeout after ${ms} ms: ${what}`)), ms).unref(),
    ),
  ]);

async function fresh() {
  if (host) {
    await host.stop().catch(() => {});
    await host.close?.();
  }
  host = openHost(kind);
  api = client(host);
  capped = false;
  peak = 0;
  const t = performance.now();
  await host.start();
  const started = Math.round(performance.now() - t);
  await api.login();
  await api.runtime(RUNTIME, "create", { id: RUNTIME, owner: "alice", application: "demo" });
  await api.admin("/admin/fragments", v1, "PUT");
  await api.runtime(RUNTIME, "install", ID);
  await api.runtime(RUNTIME, "run", `${ID}/bump`, {});
  return { started, memory: mb(host.memory()) };
}

const admin = (path, body) => timeout(api.admin(path, body), REQUEST_TIMEOUT, path);
const why = (e) =>
  String(e?.message ?? e)
    .split("\n")[0]
    .slice(0, 240);
const state = () =>
  host.alive()
    ? "host up"
    : `host gone (${JSON.stringify(host.exited())}${capped ? ", capped" : ""})`;

// ---- a series: pairs started step by step -------------------------------------------------------

/** Starts pairs `item(0..)` up to each step; per step: time, latency, memory, first failure. */
async function series(name, item, prepare, steps = STEPS) {
  log(`\n## ${name}`);
  log(
    "| pairs | start (s) | pairs/s | first call p50 / p99 (ms) | warm p50 / p99 (ms) | memory (MB) | per pair (KB) | failure |",
  );
  log("|---|---|---|---|---|---|---|---|");
  const rows = [];
  const base = host.memory();
  let done = 0;
  let failure = null;
  let lastMemory = base; // after the last batch that answered
  for (const step of steps) {
    const t0 = performance.now();
    const lat = [];
    let stepError = null;
    while (done < step && !failure) {
      const n = Math.min(BATCH, step - done);
      const items = Array.from({ length: n }, (_, i) => item(done + i));
      try {
        await prepare?.(done, n);
        const r = await admin("/admin/burst", {
          dw: DW,
          runtime: RUNTIME,
          items,
          concurrency: CONCURRENCY,
        });
        lat.push([r.p50, r.p99, r.ok]);
        if (r.failed) {
          failure = {
            at: done + r.firstErrorAt + 1,
            error: r.firstError,
            how: `a call failed (${r.failed} of ${n} in its batch); ${state()}`,
          };
          stepError = failure;
        }
        done += r.ok + r.failed;
        if (host.alive()) lastMemory = host.memory();
      } catch (e) {
        await sleep(500); // let the host's exit be seen
        failure = {
          at: done + 1,
          error: why(e),
          how: `the request failed; ${state()}; ${mb(lastMemory)} MB at ${done} pairs`,
          memoryBeforeMB: mb(lastMemory),
        };
        stepError = failure;
      }
    }
    const secs = (performance.now() - t0) / 1000;
    const started = done - (rows.at(-1)?.pairs ?? 0);
    const weighted = (k) => (lat.length ? Math.max(...lat.map((l) => l[k] ?? 0)) : null);
    const p50 = lat.length
      ? lat.map((l) => l[0]).sort((a, b) => a - b)[Math.floor(lat.length / 2)]
      : null;
    let warm = null;
    if (host.alive() && done > 0) {
      // the pairs started so far, called again: a sample of up to 200
      const sample = Array.from({ length: Math.min(200, done) }, (_, i) =>
        item(Math.floor((i * done) / Math.min(200, done))),
      );
      warm = await admin("/admin/burst", {
        dw: DW,
        runtime: RUNTIME,
        items: sample,
        concurrency: CONCURRENCY,
      }).catch((e) => ({ error: why(e) }));
      if (warm.failed && !failure)
        failure = { at: done, error: warm.firstError, how: `a warm call failed; ${state()}` };
    }
    const memory = host.alive() ? host.memory() : lastMemory;
    const row = {
      pairs: done,
      toward: step,
      startSeconds: Number(secs.toFixed(2)),
      perSecond: started && secs ? Math.round(started / secs) : null,
      firstP50: p50,
      firstP99: weighted(1),
      warmP50: warm?.p50 ?? null,
      warmP99: warm?.p99 ?? null,
      memoryMB: mb(memory),
      perPairKB: done && memory ? Math.round((memory - base) / done / 1024) : null,
      failure: stepError,
    };
    rows.push(row);
    log(
      `| ${stepError ? `${row.pairs} (of ${step})` : row.pairs} | ${row.startSeconds} | ${row.perSecond ?? "–"} | ${row.firstP50 ?? "–"} / ${row.firstP99 ?? "–"} | ${row.warmP50 ?? "–"} / ${row.warmP99 ?? "–"} | ${row.memoryMB || "–"} | ${row.perPairKB ?? "–"} | ${stepError ? `at pair ${stepError.at}: ${stepError.error} (${stepError.how})` : ""} |`,
    );
    if (failure) break;
  }
  log(
    `peak memory: ${mb(peak)} MB${failure ? `; first failure at pair ${failure.at}: ${failure.error} — ${failure.how}` : "; no failure"}`,
  );
  return { rows, failure, peakMB: mb(peak), done };
}

/** Memory while the host sits idle: when idle objects and isolates are freed. */
async function eviction(name) {
  if (!host.alive()) {
    log(`\n${name} eviction: not measured, the host is gone`);
    return null;
  }
  const points = [];
  const t0 = Date.now();
  for (const at of [0, 15, 60, 120]) {
    await sleep(Math.max(0, t0 + at * 1000 - Date.now()));
    points.push({ s: at, memoryMB: host.alive() ? mb(host.memory()) : null });
  }
  log(
    `\n${name} eviction (memory while idle): ${points.map((p) => `${p.s}s ${p.memoryMB} MB`).join(", ")}`,
  );
  return points;
}

// ---- the run ------------------------------------------------------------------------------------

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const invokeTimed = async (item) => {
  const r = await admin("/admin/burst", {
    dw: DW,
    runtime: RUNTIME,
    items: [item],
    concurrency: 1,
  });
  if (r.failed) throw new Error(r.firstError);
  return r.max;
};

log(
  `# ${DW ? "Dynamic Worker" : "FragmentDO"} limits on ${kind} (${summary.date}); cap ${mb(CAP)} MB`,
);
try {
  summary.boot = await fresh();
  log(`host start: ${summary.boot.started} ms, memory after setup: ${summary.boot.memory} MB`);

  if (ONLY.has("one")) {
    // cold start: a new pair on loaded code, and on new code
    await admin(
      "/admin/fragments/loose",
      [0, 1, 2, 3, 4, 5].map((i) => variant(90000 + i)),
    );
    const sameCode = [];
    const newCode = [];
    for (let i = 0; i < 5; i++) {
      sameCode.push(await invokeTimed({ fragment: ID, key: `cold${i}`, method: "read" }));
      newCode.push(await invokeTimed({ fragment: `${ID}${90000 + i}`, method: "read" }));
    }
    summary.cold = { sameCodeMs: median(sameCode), newCodeMs: median(newCode), sameCode, newCode };
    log(
      `\ncold start, first answer of a new pair (median of 5): same code ${summary.cold.sameCodeMs} ms [${sameCode}], new code ${summary.cold.newCodeMs} ms [${newCode}]`,
    );

    // CPU: two objects burning 500 ms at once (the DO path only)
    if (!DW) {
      const burn = (items) =>
        admin("/admin/parallel", {
          runtime: RUNTIME,
          items: items.map((i) => ({ ...i, method: "burn", args: [500] })),
        });
      await burn([
        { fragment: ID, key: "cpu1" },
        { fragment: ID, key: "cpu2" },
      ]); // warm both
      await burn([{ fragment: `${ID}${90000}` }, { fragment: `${ID}${90005}` }]);
      const same = await burn([
        { fragment: ID, key: "cpu1" },
        { fragment: ID, key: "cpu2" },
      ]);
      const diff = await burn([{ fragment: `${ID}${90000}` }, { fragment: `${ID}${90005}` }]);
      const verdict = (r) => (r.ms < 800 ? "parallel" : "serial");
      summary.cpu = { same, diff, sameIs: verdict(same), diffIs: verdict(diff) };
      log(
        `CPU, two objects burning 500 ms at once: same code ${same.ms} ms (${verdict(same)}; each ${same.each}), different code ${diff.ms} ms (${verdict(diff)}; each ${diff.each})`,
      );
    }

    // many pairs, one code
    summary.oneCode = await series(
      "many pairs, one code: N keyed instances of org.example.counter",
      (i) => ({ fragment: ID, key: `k${i}`, method: "bump" }),
    );
    summary.oneCode.eviction = await eviction("one code");
  }

  // many pairs, many codes: a fresh host
  if (ONLY.has("codes")) {
    summary.boot2 = await fresh();
    summary.manyCodes = await series(
      "many pairs, many codes: N fragments that differ by a constant, one object each",
      (i) => ({ fragment: `${ID}${i}`, method: "bump" }),
      (from, n) =>
        admin(
          "/admin/fragments/loose",
          Array.from({ length: n }, (_, i) => variant(from + i)),
        ),
      CODE_STEPS,
    );
    summary.manyCodes.eviction = await eviction("many codes");
  }

  // last, on a fresh host of its own
  // one object (or one request), k distinct dynamic workers in flight
  if (ONLY.has("fanout")) {
    summary.boot3 = await fresh();
    summary.fanout = {};
    for (const where of ["object", "worker"]) {
      const rows = [];
      for (const k of [4, 10, 11, 50, 200]) {
        const r = await admin("/admin/fanout", { k, ms: 300, where, tag: `${where}${k}` }).catch(
          (e) => ({ k, error: why(e) }),
        );
        rows.push(r);
      }
      summary.fanout[where] = rows;
      log(
        `in flight from one ${where === "object" ? "Durable Object" : "request (the Worker's fetch)"}, k distinct dynamic workers each waiting 300 ms: ${rows.map((r) => `k=${r.k}: ${r.error ? `error ${r.error}` : `${r.ok} ok${r.failed ? `, ${r.failed} failed (${r.firstError})` : ""}, ${r.ms} ms`}`).join("; ")}`,
      );
    }
  }
} catch (e) {
  log(`\nRUN FAILED: ${e?.stack ?? e}`);
  if (host?.stderr) log(`--- host stderr (tail) ---\n${host.stderr.slice(-3000)}`);
  process.exitCode = 1;
} finally {
  clearInterval(watchdog);
  if (host?.stderr) summary.stderrTail = host.stderr.slice(-3000);
  await host?.stop().catch(() => {});
  await host?.close?.();
  const suffix = `${process.argv.includes("--only") ? `-${[...ONLY].join("-")}` : ""}${DW ? "-dw" : ""}`;
  writeFileSync(
    join(import.meta.dirname, `results/limits-${kind}${suffix}.txt`),
    `${out.join("\n")}\n`,
  );
  writeFileSync(
    join(import.meta.dirname, `results/limits-${kind}${suffix}.json`),
    `${JSON.stringify(summary, null, 2)}\n`,
  );
}
