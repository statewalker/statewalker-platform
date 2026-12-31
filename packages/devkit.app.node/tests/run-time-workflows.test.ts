// Workflows of fragments loaded at run time (statewalker/statewalker-root#983; ADR
// generic-fragment-do-and-run-time-loaded-code point 6). The host's Worker holds no fragment and
// declares ONE Workflow (`FRAGMENT_WORKFLOW`). A fragment installed from the archive store starts
// instances of its own Workflows, through their API and as jobs; the host restarts mid-run and they
// resume from their last completed step. The upgrade rule: an instance finishes on the code it
// started with, whatever is installed since; the instances created after the upgrade run the new
// code. One whose archive was removed from the store ends in error. On workerd,
// CellB on Node and CellB in a browser tab.

import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadProject } from "@statewalker/cellb/node";
import type { BuiltArchive } from "@statewalker/core.host";
import { arrivals, type Departure, departures } from "@statewalker/core.host/moving";
import { cellMoving } from "@statewalker/core.host.node";
import { FACET_SPECIFIER } from "@statewalker/core.host.workerd";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  cellbProject,
  devLogin,
  type HostApp,
  type HostRun,
  runOnHost,
  viaFetch,
} from "../src/hosts/index.js";
import {
  appBuilder,
  buildFragmentArchive,
  buildSharedModules,
  RELEASE_SPECIFIERS,
  readArchive,
} from "../src/index.js";
import { catalog, workflowsApp } from "./fixtures/workflows-app/catalog.js";
import { runOnWorkerTab } from "./worker-tab.js";

const root = new URL("./fixtures/workflows-app/", import.meta.url).pathname;
const app: HostApp = {
  root,
  name: "workflows-app",
  catalog,
  ...appBuilder({
    root,
    catalog,
    fragmentFolder: () => root,
    runtimeRelease: { catalog: join(root, "catalog.ts") },
  }),
};
const ID = "org.example.flowing";
const RT = "alice/flowing";

// biome-ignore lint/suspicious/noExplicitAny: JSON replies
type Json = any;

// copies live beside the fixture, so their bare imports resolve in the workspace
const tmp = mkdtempSync(join(root, ".fragments-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/** The fragment built alone as `version`, its steps marked with it. */
async function built(version: "v1" | "v2"): Promise<BuiltArchive> {
  const dir = join(tmp, version);
  cpSync(join(root, "flowing"), dir, { recursive: true });
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ ...pkg, version: `${version.slice(1)}.0.0` }),
  );
  const server = join(dir, "src", "server.ts");
  writeFileSync(
    server,
    readFileSync(server, "utf8").replace(
      'const VERSION = "compiled"',
      `const VERSION = "${version}"`,
    ),
  );
  const { dir: out } = await buildFragmentArchive(dir, { shared: RELEASE_SPECIFIERS });
  return readArchive(out);
}

let v1: BuiltArchive;
let v2: BuiltArchive;
beforeAll(async () => {
  [v1, v2] = await Promise.all([built("v1"), built("v2")]);
  // the host release's modules for the facets, where the Worker's entry imports them
  const shared = await buildSharedModules(
    [FACET_SPECIFIER, "@statewalker/core.sdk", "@statewalker/core.sdk/schema"],
    { from: root },
  );
  mkdirSync(join(root, "workerd"), { recursive: true });
  writeFileSync(join(root, "workerd", "shared-modules.json"), JSON.stringify(shared));
}, 120_000);

const until = async (what: string, check: () => Promise<boolean>, ms = 30_000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Never: ${what}`);
};

const NAP = 5_000;

const scenario = async (run: HostRun) => {
  const api = (method: string, ...args: unknown[]) =>
    run.api("runtime", RT, method, ...args) as Promise<Json>;
  const call = (method: string, ...args: unknown[]) => api("run", `${ID}/call`, { method, args });
  const job = (id: string, cancel?: boolean) =>
    api("run", `${ID}/job`, { id, ...(cancel ? { cancel } : {}) });
  const status = async (id: string) => (await call("status", id)).status as string;

  await api("create", { id: RT, owner: "alice", application: workflowsApp.id });
  const old = ((await api("uploadArchive", v1)) as { hash: string }).hash;
  await api("install", ID);

  // installed into the running host: its Workflows start, as instances and as jobs
  expect(await call("start", "run-1", NAP)).toBe("run-1");
  expect(await call("start", "run-gone", 100)).toBe("run-gone");
  const done = (await call("startJob", "Report", NAP)) as string;
  const cancelled = (await call("startJob", "Never", 3_600_000)) as string;
  await until("the first steps", async () =>
    (await Promise.all([call("hits", "run-1"), call("hits", done), call("hits", cancelled)])).every(
      (h) => h.length === 1,
    ),
  );
  expect(await call("missing")).toMatch(/not_found/);
  expect(await api("run", `${ID}/call`, { method: "keyed", args: [], key: "k1" })).toEqual({
    workflows: false,
    jobs: false,
  });

  // upgraded mid-run: the server methods are the new version's at once, and so is a new instance
  await api("uploadArchive", v2);
  await api("upgradeFragment", ID);
  expect(await call("version")).toBe("v2");
  expect(await call("start", "run-2", 100)).toBe("run-2");

  // the host restarts mid-run: a run is the first to load its fragment's code
  await run.restart();
  await until("the job's end", async () => (await job(done)).ended !== undefined);
  for (const id of ["run-1", "run-2"]) {
    await until(`${id}'s second step`, async () => (await call("hits", id)).length === 2);
    await until(`${id}'s wait`, async () => (await status(id)) === "waiting");
    await call("send", id, "yes");
    await until(`${id}'s end`, async () => (await status(id)) === "complete");
  }
  // the instance that crossed the upgrade finished on the code it started with, each step once
  expect((await call("status", "run-1")).output).toEqual({
    one: "one:v1",
    two: "two:v1",
    go: "yes",
  });
  expect(await call("hits", "run-1")).toEqual(["one:v1", "two:v1"]);
  expect((await call("status", "run-2")).output).toEqual({
    one: "one:v2",
    two: "two:v2",
    go: "yes",
  });
  // the code id's env is the same whichever loaded it first
  expect(await call("sandbox")).toBe("sandbox");

  // the job: its starter, its log, its progress and its result, through the index as ever
  const report = await job(done);
  expect(report).toMatchObject({
    fragment: ID,
    workflow: "report",
    title: "Report",
    starter: "alice",
    status: "complete",
    progress: { done: 2, total: 2 },
    output: { version: "v1", where: "the runtime, for alice" },
  });
  expect(report.log.map((l: { text: string }) => l.text)).toContain("log:v1");
  expect(await call("hits", done)).toEqual(["one:v1"]);
  expect((await job(cancelled, true)).status).toBe("cancelled");

  // what the runtime is made of (statewalker/statewalker-root#1221): the instances it started are
  // in the host's one Workflow of loaded fragments, each by its own id
  const parts = await api("parts");
  expect(parts.objects.map((o: { name: string }) => o.name)).toEqual(
    expect.arrayContaining([RT, `${RT}/${ID}`, `${RT}/${ID}:k1`]),
  );
  const started = ["run-1", "run-2", "run-gone", done, cancelled];
  expect(parts.workflows).toHaveLength(started.length);
  for (const id of started)
    expect(parts.workflows).toContainEqual({
      workflow: "fragment-workflow",
      instance: expect.stringMatching(new RegExp(`^r[0-9a-f]{32}-${id}$`)),
    });
  expect(parts.bytes).toBeGreaterThan(0);
  // it is here already, and its archive in the store; one the store lacks is a reason too
  const kinds = async (given: Json) =>
    (await api("canTake", given)).reasons.map((r: { kind: string }) => r.kind);
  expect(await kinds(parts)).toEqual(["address"]);
  const fragments = parts.fragments.map((f: Json) =>
    f.id === ID ? { ...f, archive: "0123456789abcdef" } : f,
  );
  expect(await kinds({ ...parts, fragments })).toEqual(["address", "version"]);

  // the old archive removed from the store: an instance that still needs it ends in error
  await until("run-gone's wait", async () => (await call("hits", "run-gone")).length === 2);
  await api("removeArchive", ID, old);
  await run.restart();
  await call("send", "run-gone", "yes");
  await until("run-gone's end", async () => (await status("run-gone")) === "errored");
  expect(JSON.stringify((await call("status", "run-gone")).error)).toContain(
    `No archive ${ID}@${old}`,
  );
};

for (const host of ["workerd", "cellb", "browser"] as const)
  test(`on ${host}: a fragment installed at run time runs its Workflows, each on the code it started with`, async () => {
    await (host === "browser" ? runOnWorkerTab(app, scenario) : runOnHost(app, host, scenario));
  }, 300_000);

test("an application of loaded code moves to another server, its Workflows going on there", async () => {
  // both supervisors keep the runtime's and the instances' data in the databases of their facets
  await app.buildWorkerd({ devLogin: true });
  const at = async (name: string) => {
    const project = await loadProject(
      cellbProject(root, join(tmp, `${name}-project`), {}, catalog),
      { data: join(tmp, `${name}-data`) },
    );
    const host = cellMoving(project.runtime, (request) => project.fetch(request));
    const arrive = arrivals(host);
    const fetch = async (request: Request) => (await arrive(request)) ?? host.fetch(request);
    const login = devLogin(fetch);
    const api = viaFetch(fetch, login);
    return { project, host, fetch, login, api };
  };
  const [from, to] = [await at("from"), await at("to")];
  try {
    const log = new Map<string, Departure>();
    const ends = departures(
      from.host,
      {
        get: async (id) => log.get(id),
        put: async (d) => void log.set(d.runtime, d),
        delete: async (id) => void log.delete(id),
        list: async () => [...log.values()],
      },
      to.fetch,
    );
    const call = (host: typeof from, method: string, ...args: unknown[]) =>
      host.api("runtime", RT, "run", `${ID}/call`, { method, args }) as Promise<Json>;
    await from.api("runtime", RT, "create", {
      id: RT,
      owner: "alice",
      application: workflowsApp.id,
    });
    await from.api("runtime", RT, "uploadArchive", v1);
    await from.api("runtime", RT, "install", ID);
    await call(from, "start", "run", 3000);
    const job = await call(from, "startJob", "Report", 3000);
    await until("the first steps", async () => (await call(from, "hits", job)).length === 1);

    const move = {
      runtime: RT,
      to: "http://to.test",
      token: await from.login("alice"),
      theirToken: await to.login("alice"),
    };
    // the server lacks the installed fragment: nothing stops here
    expect(await ends.move(move)).toMatchObject({ ok: false, reasons: [{ kind: "version" }] });
    const other = "alice/other";
    await to.api("runtime", other, "create", {
      id: other,
      owner: "alice",
      application: workflowsApp.id,
    });
    await to.api("runtime", other, "uploadArchive", v1);
    expect(await ends.move(move)).toMatchObject({ ok: true });

    await until("the job's end", async () => {
      const { ended } = (await to.api("runtime", RT, "run", `${ID}/job`, { id: job })) as Json;
      return ended !== undefined;
    });
    expect(await call(to, "hits", job)).toEqual(["one:v1"]);
    await until(
      "the run's wait",
      async () => (await call(to, "status", "run")).status === "waiting",
    );
    await call(to, "send", "run", "yes");
    await until(
      "the run's end",
      async () => (await call(to, "status", "run")).status === "complete",
    );
    expect(await call(to, "hits", "run")).toEqual(["one:v1", "two:v1"]);
    await expect(call(from, "hits", "run")).rejects.toThrow();
  } finally {
    await from.project.close();
    await to.project.close();
  }
}, 120_000);
