// The app runtime's supervisor at the realistic load (statewalker/statewalker-root#982; the #974
// `runtime500` load, ADR generic-fragment-do-and-run-time-loaded-code point 9): N fragments,
// each found only in the archive store, installed into ONE app runtime on workerd as one change,
// then each called through its command. The runtime's code is one dynamic worker with
// every archive's runtime half. Fails when a fragment doesn't answer, when the object holds more
// than one dynamic worker, or when the host's memory or the last install's restart passes its
// budget.
//
//   node tests/limits/runtime-fragments.ts workerd [--fragments 500] [--one-by-one]
//
// Budgets (provisional, about three times the first measurement, 204 MB and 590 ms at 500 on a
// 4-core container; to be set in spec statewalker-root#977):
// RUNTIME_MB_BUDGET (default 600) for workerd's memory with every runtime half loaded, and
// RESTART_MS_BUDGET (default 2,000) for the install (the facet restarted on N archives).
// CellB in the browser waits for statewalker/cellb.dev#501.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { StoredArchive } from "@statewalker/core.app-runtime";
import type { Application, Catalog } from "@statewalker/core.kernel";
import {
  appBuilder,
  buildFragmentArchive,
  RELEASE_SPECIFIERS,
} from "@statewalker/devkit.app-shell.node";
import { type HostApp, runOnHost } from "@statewalker/devkit.app-shell.node/hosts";

// the fixture's catalog, by its file (Node runs this script as it is)
const { catalog, supervisedApp } = (await import(
  new URL("../fixtures/supervised-app/catalog.ts", import.meta.url).href
)) as { catalog: Catalog; supervisedApp: Application };

const host = process.argv[2] ?? "workerd";
if (host !== "workerd")
  throw new Error(`${host}: only workerd for now (statewalker/cellb.dev#501)`);
const flag = process.argv.indexOf("--fragments");
const N = flag > 0 ? Number(process.argv[flag + 1]) : 500;
const MB_BUDGET = Number(process.env.RUNTIME_MB_BUDGET ?? 600);
const RESTART_BUDGET = Number(process.env.RESTART_MS_BUDGET ?? 2_000);

const root = new URL("../fixtures/supervised-app/", import.meta.url).pathname;
const app: HostApp = {
  root,
  name: "supervised-app",
  catalog,
  ...appBuilder({
    root,
    catalog,
    fragmentFolder: () => root,
    runtimeRelease: { catalog: join(root, "catalog.ts") },
  }),
};
const RT = "alice/many";
const ID = "org.example.loaded";

// one fragment built alone; each of the N is that archive with another id (another code)
const built = await buildFragmentArchive(join(root, "fragments", "loaded"), {
  shared: RELEASE_SPECIFIERS,
  out: join(root, "workerd", "limits-archive"),
});
const source = readFileSync(join(built.dir, built.manifest.halves.runtime.file), "utf8");
const hash16 = (code: string) => createHash("sha256").update(code).digest("hex").slice(0, 16);
const archiveOf = (i: number): StoredArchive => {
  const id = `${ID}-${i}`;
  const code = source.replaceAll(ID, id);
  const hash = hash16(code);
  const half = { file: `runtime.${hash}.js`, hash, imports: built.manifest.halves.runtime.imports };
  return {
    manifest: { id, version: "1.0.0", package: `@example/loaded-${i}`, halves: { runtime: half } },
    files: { [half.file]: code },
  };
};

/** The PSS of every workerd process serving this application, in MB (Linux /proc). */
function workerdMb(): number {
  let kb = 0;
  for (const pid of readdirSync("/proc").filter((p) => /^\d+$/.test(p))) {
    try {
      const cmd = readFileSync(`/proc/${pid}/cmdline`, "utf8");
      if (!cmd.includes("workerd") || !cmd.includes("serve")) continue;
      const m = readFileSync(`/proc/${pid}/smaps_rollup`, "utf8").match(/^Pss:\s+(\d+) kB/m);
      kb += Number(m?.[1] ?? 0);
    } catch {}
  }
  return Math.round(kb / 1024);
}

const failures: string[] = [];
await runOnHost(app, "workerd", async (run) => {
  const api = (method: string, ...args: unknown[]) => run.api("runtime", RT, method, ...args);
  await api("create", { id: RT, owner: "alice", application: supervisedApp.id });
  const t0 = Date.now();
  for (let i = 0; i < N; i++) await api("uploadArchive", archiveOf(i));
  console.log(`uploaded ${N} archives in ${Date.now() - t0} ms`);
  // as the #974 load: every archive in the repository, one change (one repository version);
  // `--one-by-one`, an install each (each a code of its own: workerd keeps every one loaded)
  let last = 0;
  const t1 = Date.now();
  if (process.argv.includes("--one-by-one"))
    for (let i = 0; i < N; i++) {
      const t = Date.now();
      await api("install", `${ID}-${i}`);
      last = Date.now() - t;
      if ((i + 1) % 50 === 0)
        console.log(`${i + 1} installed: last install ${last} ms, workerd ${workerdMb()} MB`);
    }
  else {
    await api(
      "install",
      Array.from({ length: N }, (_, i) => `${ID}-${i}`),
    );
    last = Date.now() - t1;
  }
  console.log(`installed ${N} in ${Date.now() - t1} ms, workerd ${workerdMb()} MB`);
  // each one answers through its command, 8 at a time
  const lat: number[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (next < N) {
        const i = next++;
        const t = Date.now();
        const answer = await api("run", `${ID}-${i}/hello`, {}).catch((e: Error) => e.message);
        lat.push(Date.now() - t);
        if (answer !== "loaded v1") failures.push(`${ID}-${i}: ${String(answer)}`);
      }
    }),
  );
  lat.sort((a, b) => a - b);
  const mb = workerdMb();
  const s = (await api("supervision")) as { workers: string[]; code: string };
  console.log(
    JSON.stringify({
      fragments: N,
      lastInstallMs: last,
      callP50: lat[Math.floor(lat.length / 2)],
      callMax: lat.at(-1),
      workerdMb: mb,
      workers: s.workers.length,
    }),
  );
  if (s.workers.length !== 1)
    failures.push(`the runtime holds ${s.workers.length} dynamic workers`);
  if (mb > MB_BUDGET) failures.push(`workerd uses ${mb} MB, over the budget of ${MB_BUDGET} MB`);
  if (last > RESTART_BUDGET)
    failures.push(`the last install took ${last} ms, over the budget of ${RESTART_BUDGET} ms`);
});
if (failures.length) {
  console.error(failures.slice(0, 20).join("\n"));
  process.exit(1);
}
console.log("OK");
