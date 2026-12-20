// PROTOTYPE (statewalker/statewalker-root#974): the realistic load of one application runtime on
// one host, with no distribution: up to 500 distinct fragments in the repository, ALL installed in
// one app runtime, each called through its command (the runtime's facet runs its adapter, which
// calls the fragment's own FragmentDO). So the runtime's one dynamic worker holds every archive,
// and each fragment has its own instance pair and its own code id.
//
//   node build.mjs && node runtime500.mjs <workerd|cellb|browser> [--max 500] [--cap-gb 11]
//
// Per step: the repository upload, the runtime's restart on the new version (its facet starts
// with N fragments), installing the new fragments, the first call of each, a warm call of each,
// and the memory. The runner kills the host past --cap-gb, as limits.mjs does.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ID, variant } from "./archives.mjs";
import { client, openHost } from "./hosts/hosts.mjs";

const kind = process.argv[2] ?? "workerd";
const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : d;
};
const MAX = arg("max", 500);
const CAP = arg("cap-gb", 11) * 2 ** 30;
const STEPS = [10, 50, 100, 250, 500].filter((n) => n <= MAX);
const RUNTIME = "alice/demo";
const mb = (b) => Math.round(b / 2 ** 20);
const out = [];
const log = (s) => {
  console.log(s);
  out.push(s);
};
const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : null;
};
const why = (e) =>
  String(e?.message ?? e)
    .split("\n")[0]
    .slice(0, 240);

const host = openHost(kind);
const api = client(host);
const rt = (method, ...a) => api.runtime(RUNTIME, method, ...a);
let peak = 0;
let capped = false;
const watchdog = setInterval(async () => {
  if (!host.alive()) return;
  const m = host.memory();
  peak = Math.max(peak, m);
  if (m > CAP && !capped) {
    capped = true;
    log(`!! runner's memory cap: ${mb(m)} MB > ${mb(CAP)} MB; killing the host`);
    await host.kill?.();
  }
}, 500);
const timed = async (f) => {
  const t = performance.now();
  const v = await f();
  return [v, Math.round(performance.now() - t)];
};
/** Calls `f(i)` for each i, `c` at a time: the latencies. */
const pool = async (n, c, f) => {
  const lat = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(c, n) }, async () => {
      while (next < n) {
        const i = next++;
        const [, ms] = await timed(() => f(i));
        lat.push(ms);
      }
    }),
  );
  return lat;
};

log(
  `# ${MAX} fragments in one app runtime on ${kind} (${new Date().toISOString()}); cap ${mb(CAP)} MB`,
);
log(
  "| fragments | upload (ms) | runtime restart (ms) | install new (ms) | first call p50 / p99 (ms) | warm p50 / p99 (ms) | memory (MB) | failure |",
);
log("|---|---|---|---|---|---|---|---|");
const rows = [];
let failure = null;
try {
  await host.start();
  await api.login();
  await rt("create", { id: RUNTIME, owner: "alice", application: "demo" });
  let have = 0;
  for (const n of STEPS) {
    const row = { fragments: n };
    try {
      const fresh = Array.from({ length: n - have }, (_, i) => variant(have + i));
      [, row.uploadMs] = await timed(() => api.admin("/admin/fragments/repository", fresh));
      // the first runtime call after the new version restarts its facet on all N archives
      [, row.restartMs] = await timed(() => rt("describe"));
      [, row.installMs] = await timed(async () => {
        for (const a of fresh) await rt("install", a.manifest.id);
      });
      const ids = Array.from({ length: n }, (_, i) => `${ID}${i}`);
      const first = await pool(n - have, 8, (i) => rt("run", `${ids[have + i]}/bump`, {}));
      row.firstP50 = pct(first, 0.5);
      row.firstP99 = pct(first, 0.99);
      const warm = await pool(n, 8, async (i) => {
        const v = await rt("run", `${ids[i]}/read`, {});
        if (v.count < 1 || v.variant !== `v${i}`)
          throw new Error(`fragment ${i} answered ${JSON.stringify(v)}`);
      });
      row.warmP50 = pct(warm, 0.5);
      row.warmP99 = pct(warm, 0.99);
      have = n;
    } catch (e) {
      failure = {
        at: n,
        error: why(e),
        how: host.alive()
          ? "host up"
          : `host gone (${JSON.stringify(host.exited())}${capped ? ", capped" : ""})`,
      };
      row.failure = failure;
    }
    row.memoryMB = host.alive() ? mb(host.memory()) : null;
    rows.push(row);
    const f = (v) => v ?? "–";
    log(
      `| ${n} | ${f(row.uploadMs)} | ${f(row.restartMs)} | ${f(row.installMs)} | ${f(row.firstP50)} / ${f(row.firstP99)} | ${f(row.warmP50)} / ${f(row.warmP99)} | ${f(row.memoryMB)} | ${failure ? `${failure.error} (${failure.how})` : ""} |`,
    );
    if (failure) break;
  }
  log(
    `peak memory: ${mb(peak)} MB; ${failure ? `first failure at ${failure.at} fragments: ${failure.error}` : `all ${MAX} fragments answered`}`,
  );
} catch (e) {
  log(`\nRUN FAILED: ${e?.stack ?? e}`);
  process.exitCode = 1;
} finally {
  clearInterval(watchdog);
  if (host.stderr && failure) log(`--- host stderr (tail) ---\n${host.stderr.slice(-1500)}`);
  await host.stop().catch(() => {});
  await host.close?.();
  writeFileSync(join(import.meta.dirname, `results/runtime500-${kind}.txt`), `${out.join("\n")}\n`);
  writeFileSync(
    join(import.meta.dirname, `results/runtime500-${kind}.json`),
    `${JSON.stringify({ host: kind, rows, failure, peakMB: mb(peak) }, null, 2)}\n`,
  );
}
