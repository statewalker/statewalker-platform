// The fragment supervisor (statewalker/statewalker-root#981; ADR
// generic-fragment-do-and-run-time-loaded-code point 2) on the Worker hosts: the scenario of the
// prototype (#974) through the platform's own FragmentDO. A fragment built alone into archives
// (v1, v2) is uploaded to the host's store and installed; each of its instances loads one dynamic
// worker, code id `<fragment id>@<server hash>`, and runs the server half in a facet. Its data and
// its alarm survive a restart of the host, an upgrade, and a remove followed by a reinstall; keyed
// instances keep their own data and alarms; the server half's env holds only the loader it declares,
// a forwarding stub of the host's; a removal with its data purges the facet's storage. It runs on
// workerd, CellB on Node and CellB in a browser tab (tests/worker-tab.ts, no page): cellb.dev#500,
// #501 and #556 made the same Worker run there.

import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BuiltArchive } from "@statewalker/core.host";
import { FACET_SPECIFIER } from "@statewalker/core.host.workerd";
import { afterAll, expect, test } from "vitest";
import { type HostApp, runOnHost, type Scenario } from "../src/hosts/index.js";
import { appBuilder, buildFragmentArchive, buildSharedModules, readArchive } from "../src/index.js";
import { earlierForm } from "./archives.js";
import {
  catalog,
  ID,
  supervisorApp,
  counterTokens as t,
} from "./fixtures/supervisor-app/catalog.js";
import { runOnWorkerTab } from "./worker-tab.js";

const root = new URL("./fixtures/supervisor-app/", import.meta.url).pathname;
const app: HostApp = {
  root,
  name: "supervisor-app",
  catalog,
  ...appBuilder({ root, catalog, fragmentFolder: () => root }),
};
const RT = "alice/supervised";

// the archives: the counter's source with its version marker replaced, each built alone
const tmp = join(root, ".archive-build");
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
async function built(version: "v1" | "v2"): Promise<BuiltArchive> {
  const dir = join(tmp, version);
  rmSync(dir, { recursive: true, force: true });
  cpSync(join(root, "counter"), dir, { recursive: true });
  const index = join(dir, "src", "index.ts");
  writeFileSync(
    index,
    readFileSync(index, "utf8").replace(
      'const VERSION = "compiled"',
      `const VERSION = "${version}"`,
    ),
  );
  // the archive's version is its package's
  const pkg = join(dir, "package.json");
  writeFileSync(
    pkg,
    JSON.stringify({
      ...JSON.parse(readFileSync(pkg, "utf8")),
      version: `${version.slice(1)}.0.0`,
    }),
  );
  const { dir: out } = await buildFragmentArchive(dir, {
    shared: ["@statewalker/core.sdk", "@statewalker/core.sdk/schema"],
  });
  return readArchive(out);
}

/** The host release's shared modules, where the Worker's entry imports them. */
async function writeShared(imports: string[]) {
  const shared = await buildSharedModules([FACET_SPECIFIER, ...imports], { from: root });
  mkdirSync(join(root, "workerd"), { recursive: true });
  writeFileSync(join(root, "workerd", "shared-modules.json"), JSON.stringify(shared));
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

const scenario = async (host: "workerd" | "cellb" | "browser") => {
  const v1 = await built("v1");
  const v2 = await built("v2");
  await writeShared([
    ...new Set([
      ...v1.manifest.files.flatMap((f) => (f.role === "server" ? f.imports : [])),
      ...v2.manifest.files.flatMap((f) => (f.role === "server" ? f.imports : [])),
    ]),
  ]);
  const out: Record<string, unknown> = {};
  const onHost = (scenario: Scenario) =>
    host === "browser" ? runOnWorkerTab(app, scenario) : runOnHost(app, host, scenario);
  await onHost(async (run) => {
    const api = (method: string, ...args: unknown[]) => run.api("runtime", RT, method, ...args);
    // a command's answer (null comes back as nothing)
    const cmd = async (c: { id: string }, args: object = {}) =>
      (await api("run", c.id, args)) ?? null;
    const stats = (key?: string) =>
      run.api("fragment", `${RT}/${ID}${key ? `:${key}` : ""}`, "stats") as Promise<{
        loaded?: { code: string | null; starts: number; workers: string[] };
      }>;
    await api("create", { id: RT, owner: "alice", application: supervisorApp.id });
    // built before manifests had a version: it runs, and the new form upgrades it, its data kept
    const h1 = ((await api("uploadArchive", earlierForm(v1))) as { hash: string }).hash;
    await api("install", ID);

    // installed: the loaded code runs, in one dynamic worker
    out.version1 = await cmd(t.Version);
    out.count1 = [await cmd(t.Inc), await cmd(t.Inc)];
    out.env = await cmd(t.Env);
    out.sandbox = await cmd(t.Sandbox);
    out.lent = await cmd(t.Lent);
    // not in a tab, whose loaded Workers share its host's realm: it would stop with it (#820)
    if (host !== "browser") out.stuck = await cmd(t.Stuck);
    out.stats1 = (await stats()).loaded;

    // a warm call, through the runtime: the edge, the runtime, the supervisor and its facet
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      await cmd(t.Get);
      times.push(performance.now() - t0);
    }
    out.warmMs = median(times);

    // restart: the data stays, the alarm armed in the facet fires through its supervisor
    await cmd(t.Arm, { at: Date.now() + 1_500 });
    await run.restart();
    out.afterRestart = await cmd(t.Get);
    for (let i = 0; i < 100 && (await cmd(t.Fired)) === null; i++)
      await new Promise((r) => setTimeout(r, 100));
    out.fired = await cmd(t.Fired);

    // upgrade: the facet restarts on the new code, its storage stays
    await api("uploadArchive", v2);
    await api("upgradeFragment", ID);
    out.version2 = await cmd(t.Version);
    out.afterUpgrade = await cmd(t.Get);
    out.stats2 = (await stats()).loaded;

    // remove (its data kept), then reinstall
    await api("remove", ID);
    out.removed = await cmd(t.Version).then(
      (v) => v,
      (e: Error) => `refused: ${e.message}`,
    );
    await api("install", ID);
    out.reinstalled = { version: await cmd(t.Version), count: await cmd(t.Get) };

    // keyed instances: one object each, one code id
    await cmd(t.Inc, { key: "k1" });
    await cmd(t.Inc, { key: "k2" });
    await cmd(t.Inc, { key: "k2" });
    await cmd(t.Arm, { key: "k2", at: Date.now() + 1_000 });
    out.keyed = { k1: await cmd(t.Get, { key: "k1" }), k2: await cmd(t.Get, { key: "k2" }) };
    for (let i = 0; i < 100 && (await cmd(t.Fired, { key: "k2" })) === null; i++)
      await new Promise((r) => setTimeout(r, 100));
    out.keyedFired = {
      k1: await cmd(t.Fired, { key: "k1" }),
      k2: await cmd(t.Fired, { key: "k2" }),
    };
    out.keyedStats = [(await stats("k1")).loaded, (await stats("k2")).loaded];

    // removed with its data: every instance's facet storage goes
    await api("remove", ID, { deleteData: true });
    await api("install", ID);
    out.purged = { main: await cmd(t.Get), k2: await cmd(t.Get, { key: "k2" }) };
    out.h1 = h1;
  });
  return out;
};

const BUDGET_MS = { workerd: 22, cellb: 48, browser: 48 };

for (const host of ["workerd", "cellb", "browser"] as const)
  test(`on ${host}: each instance runs its server half from the store in a facet`, async () => {
    const r = await scenario(host);
    const s1 = r.stats1 as { code: string; workers: string[] };
    expect(r.version1).toBe("v1");
    expect(r.count1).toEqual([1, 2]);
    // the facet's env: only the loader the archive declares, no secret of the host
    expect(r.env).toEqual({ names: ["LOADER"], secret: null });
    expect(r.sandbox).toBe("hello from a sandbox");
    // its dynamic worker's own methods too, functions among their arguments (statewalker-platform#419)
    expect(r.lent).toBe("project package-a package-b refused");
    // one that never yields is ended by its handle where the host can (statewalker-platform#819);
    // workerd ends none, and its handle says so
    if (host === "cellb") expect(r.stuck).toEqual({ ends: true, first: "ended", next: "anew" });
    if (host === "workerd") expect(r.stuck).toEqual({ ends: false });
    expect(s1.code).toMatch(new RegExp(`^${ID.replaceAll(".", "\\.")}@[0-9a-f]{16}\\+loader$`));
    expect(s1.workers).toEqual([s1.code]);
    expect(r.afterRestart).toBe(2);
    expect(r.fired).toBe("main");
    expect(r.version2).toBe("v2");
    expect(r.afterUpgrade).toBe(2);
    const s2 = r.stats2 as { code: string; workers: string[] };
    expect(s2.code).not.toBe(s1.code);
    expect(s2.workers).toEqual([s2.code]);
    // removed: the runtime no longer has the fragment
    expect(String(r.removed)).toMatch(/^refused/);
    expect(r.reinstalled).toEqual({ version: "v2", count: 2 });
    expect(r.keyed).toEqual({ k1: 1, k2: 2 });
    expect(r.keyedFired).toEqual({ k1: null, k2: "k2" });
    const [k1, k2] = r.keyedStats as { code: string; workers: string[] }[];
    expect(k1?.workers).toEqual([s2.code]);
    expect(k2?.workers).toEqual([s2.code]);
    expect(r.purged).toEqual({ main: 0, k2: 0 });
    // within 2x of the prototype's warm call on the host (fragment-do-limits.md: workerd 11 ms,
    // CellB on Node and in the browser 24 ms); in the browser it includes the test's own hop into
    // the tab. Only logged on CI: its runners share their cores with the other packages' tests
    // (a workerd median of 27 ms there), so the bar is a measurement on a quiet machine.
    if (!process.env.CI) expect(r.warmMs).toBeLessThan(BUDGET_MS[host]);
    console.log(`${host}: a warm call through the runtime, median of 20: ${r.warmMs} ms`);
  }, 300_000);
