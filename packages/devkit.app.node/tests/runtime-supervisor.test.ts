// The app runtime's supervisor (statewalker/statewalker-root#982; ADR
// generic-fragment-do-and-run-time-loaded-code point 3): the runtime's code is ONE
// dynamic worker per repository version, `runtime@<repository version>`, from the host release's
// runtime modules (buildRuntimeRelease) and the runtime halves of the archives it installed. A
// fragment found only in the archive store installs into a running app runtime and answers its
// commands with no restart of the host; an upgrade runs the new version's code; a fragment whose
// requirements nothing meets is refused once its code is loaded, and the runtime stays on its
// previous code; a removed fragment's command fails as `contribution-removed`; the supervisor holds
// one dynamic worker throughout, and a woken object starts on its repository's code. On workerd
// on CellB on Node and on CellB in a browser tab (statewalker/statewalker-root#981 brought CellB's
// fixes; tests/worker-tab.ts runs the tab without a page).

import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type BuiltArchive, PEOPLE } from "@statewalker/core.host";
import { afterAll, expect, test } from "vitest";
import { cellbHost, type HostApp, runOnHost, type Scenario } from "../src/hosts/index.js";
import { devLogin, viaFetch } from "../src/hosts/kit.js";
import { appBuilder, buildFragmentArchive, RELEASE_SPECIFIERS, readArchive } from "../src/index.js";
import { changed } from "./archives.js";
import { BUILTIN, catalog, supervisedApp } from "./fixtures/supervised-app/catalog.js";
import { runOnWorkerTab } from "./worker-tab.js";

const root = new URL("./fixtures/supervised-app/", import.meta.url).pathname;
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
const RT = "alice/supervised";
const BOB = "bob/supervised";
const LOADED = "org.example.loaded";
const NEEDY = "org.example.needy";
const BROKEN = "org.example.broken";
const OTHER = "org.example.other";

// copies live beside the fixtures, so their bare imports resolve in the workspace
const tmp = mkdtempSync(join(root, ".fragments-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/** The fragment `name` of the fixture built alone, at `version`, with its answer changed. */
async function built(
  name: string,
  version: string,
  answer?: string,
  id?: string,
): Promise<BuiltArchive> {
  const dir = join(tmp, `${id ?? name}-${version}`);
  cpSync(join(root, "fragments", name), dir, { recursive: true });
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ ...pkg, version }));
  const index = join(dir, "src", "index.ts");
  let source = readFileSync(index, "utf8");
  if (answer) source = source.replace("loaded v1", answer);
  else if (name === "loaded") {
    // its answer comes from the `/api` of a fragment that no host here has
    const absent = join(dir, "node_modules", "@statewalker", "fragment.absent");
    mkdirSync(absent, { recursive: true });
    const manifest = { name: "@statewalker/fragment.absent", exports: { "./api": "./api.js" } };
    writeFileSync(join(absent, "package.json"), JSON.stringify(manifest));
    writeFileSync(
      join(absent, "api.js"),
      'import { adapterToken } from "@statewalker/core.sdk";\nexport const Said = adapterToken("loaded v1");\n',
    );
    source = `import { Said } from "@statewalker/fragment.absent/api";\n${source.replace('"loaded v1"', "Said.id")}`;
  }
  if (id) source = source.replace(LOADED, id);
  writeFileSync(index, source);
  const { dir: out } = await buildFragmentArchive(dir, { shared: RELEASE_SPECIFIERS });
  return readArchive(out);
}

/** `archive` as fragment BROKEN, its runtime half importing a module the release lacks. */
const broken = (archive: BuiltArchive) =>
  changed(
    archive,
    BROKEN,
    (code) => `import "@statewalker/core.nothing";\n${code.replaceAll(LOADED, BROKEN)}`,
    { roles: ["runtime"], imports: ["@statewalker/core.nothing"] },
  );

type Supervision = { supervised: boolean; code: string; starts: number; workers: string[] };

for (const host of ["workerd", "cellb", "browser", "cloudflare"] as const)
  test(`on ${host}: a fragment from the store installs, upgrades and leaves a running runtime`, async () => {
    const v1 = await built("loaded", "1.0.0");
    const v2 = await built("loaded", "1.1.0", "loaded v2");
    const needy = await built("needy", "1.0.0");
    const out: Record<string, unknown> = {};
    const onHost = (scenario: Scenario) =>
      host === "browser" ? runOnWorkerTab(app, scenario) : runOnHost(app, host, scenario);
    await onHost(async (run) => {
      const api = (method: string, ...args: unknown[]) => run.api("runtime", RT, method, ...args);
      const hello = () => api("run", `${LOADED}/hello`, {});
      const supervision = async () => (await api("supervision")) as Supervision;
      const repository = async () => ((await api("describe")) as { repository: string }).repository;

      await api("create", { id: RT, owner: "alice", application: supervisedApp.id });
      out.builtin = await api("run", `${BUILTIN}/ping`, {});
      // the application's storage backends, in the runtime's own code too (statewalker-platform#925)
      out.backends = ((await api("describe")) as { backends: string[] }).backends;
      out.start = await supervision();

      const h1 = ((await api("uploadArchive", v1)) as { hash: string }).hash;
      out.installed = await api("install", LOADED);
      out.v1 = await hello();
      out.variables = await api("run", `${LOADED}/variables`, {});
      // what the installed code reaches of the host's objects: its own runtime's, no one else's,
      // also where another user's runtime has the same code
      const bob = (method: string, ...args: unknown[]) => run.api("runtime", BOB, method, ...args);
      await bob("create", { id: BOB, owner: "bob", application: supervisedApp.id });
      await bob("uploadArchive", v1);
      await bob("install", LOADED);
      const reach = async (rt: string, me: string, other: string, theirs: string) => {
        const facts = { kind: supervisedApp.id, members: {} };
        const calls = {
          ownSettings: ["PROFILE", me, "settings"],
          ownArchives: ["STORE", "host", "list", me],
          ownInstance: ["FRAGMENT", `${rt}/${LOADED}`, "stats"],
          ownIndex: ["PROFILE", other, "unlistRuntime", rt],
          principal: ["PROFILE", other, "principal"],
          person: ["PROFILE", me, "personOf"],
          enroll: ["PROFILE", me, "enroll", "key", { id: "i", expires: 0, recover: true }],
          settings: ["PROFILE", other, "settings"],
          vault: ["PROFILE", other, "vaultKeys"],
          index: ["PROFILE", other, "unlistRuntime", theirs],
          archives: ["STORE", "host", "list", other],
          release: ["STORE", "host", "release", me, theirs, LOADED, "0123456789abcdef"],
          instance: ["FRAGMENT", `${theirs}/${LOADED}`, "stats"],
          runtime: ["RUNTIME", theirs, "dump"],
          ownAddress: ["ADDRESSES", "host", "take", rt, { fragment: LOADED, key: "k", name: me }],
          address: ["ADDRESSES", "host", "take", theirs, { fragment: LOADED, key: "k", name: "x" }],
          free: ["ADDRESSES", "host", "free", theirs, other],
          whoseAddress: ["ADDRESSES", "host", "target", other],
          ownListing: ["PROFILE", PEOPLE, "hostApplication", rt, { ...facts, owner: me }],
          listedAsTheirs: ["PROFILE", PEOPLE, "hostApplication", rt, { ...facts, owner: other }],
          listing: ["PROFILE", PEOPLE, "hostApplication", theirs, { ...facts, owner: me }],
          use: ["PROFILE", PEOPLE, "hostUse", theirs, 1, {}, true],
          limits: ["PROFILE", PEOPLE, "hostLimits", other, true],
          named: ["PROFILE", "key:k", "isNamed"],
          nameOfKey: ["PROFILE", "key:k", "keyOf"],
        };
        const answers = (await run.api("runtime", rt, "run", `${LOADED}/reach`, {
          calls: Object.values(calls),
        })) as string[];
        return Object.fromEntries(Object.keys(calls).map((k, i) => [k, answers[i]]));
      };
      out.aliceReaches = await reach(RT, "alice", "bob", BOB);
      out.bobReaches = await reach(BOB, "bob", "alice", RT);
      // the runtime's connections reach its facet through the supervisor
      out.connected = await run.connect(RT, "events").then(
        () => true,
        (e: Error) => e.message,
      );
      // a removed runtime's window is the supervisor's alarm (a facet cannot set one)
      await api("removeRuntime");
      await api("restoreRuntime");
      out.afterInstall = { supervision: await supervision(), repository: await repository() };

      await api("uploadArchive", v2);
      await api("upgradeFragment", LOADED);
      out.v2 = await hello();
      out.builtinAfter = await api("run", `${BUILTIN}/ping`, {});
      out.afterUpgrade = { supervision: await supervision(), repository: await repository() };

      // a fragment whose requirements nothing meets: refused, and nothing changes
      await api("uploadArchive", needy);
      out.needy = await api("install", NEEDY).then(
        () => "installed",
        (e: Error) => e.message,
      );
      out.afterNeedy = {
        supervision: await supervision(),
        repository: await repository(),
        fragments: ((await api("describe")) as { fragments: string[] }).fragments,
        needyArchive: ((await api("archives", NEEDY)) as { runtimes: string[] }[])[0]?.runtimes,
        v2: await hello(),
      };

      // an archive whose code doesn't load (an import the release lacks): refused, and the
      // runtime goes back to its code
      await api("uploadArchive", await broken(v1));
      out.broken = await api("install", BROKEN).then(
        () => "installed",
        (e: Error) => e.message,
      );
      out.afterBroken = {
        supervision: await supervision(),
        repository: await repository(),
        fragments: ((await api("describe")) as { fragments: string[] }).fragments,
        archive: ((await api("archives", BROKEN)) as { runtimes: string[] }[])[0]?.runtimes,
        v2: await hello(),
      };

      // two installs at once: each gets its own result, and the refused one leaks no archive
      await api("uploadArchive", await built("loaded", "1.0.0", "other", OTHER));
      const both = await Promise.allSettled([api("install", NEEDY), api("install", OTHER)]);
      out.concurrent = {
        settled: both.map((b) => b.status),
        fragments: ((await api("describe")) as { fragments: string[] }).fragments,
        used: [
          ...((await api("archives", NEEDY)) as { runtimes: string[] }[]),
          ...((await api("archives", OTHER)) as { runtimes: string[] }[]),
        ].flatMap((a) => a.runtimes),
      };
      await api("remove", OTHER);

      // a woken object starts on its repository's code
      await run.restart();
      out.afterRestart = { v2: await hello(), supervision: await supervision() };

      await api("remove", LOADED);
      out.removed = await hello().then(
        () => "answered",
        (e: Error) => e.message,
      );
      out.afterRemove = { supervision: await supervision(), repository: await repository() };
      out.h1 = h1;
    });

    expect(out.builtin).toBe("built in");
    expect(out.backends).toContain("fixture");
    expect(out.start).toMatchObject({ supervised: true, code: "runtime@", workers: ["runtime@"] });
    expect(out.installed).toEqual([BUILTIN, LOADED]);
    expect(out.v1).toBe("loaded v1");
    // the key that signs tokens, and the Worker's other variables, stay out of its reach; who may
    // bring applications here (a tab says so), is the runtime's to answer
    expect(out.variables).toEqual([
      "AUTH_PUBLIC_KEY",
      // that anybody signs in as anybody here, so that no keeper is asked for (core.host's trust.ts)
      ...(host === "browser" ? ["AUTH_ARRIVALS", "AUTH_DEV"] : ["AUTH_DEV", "PUBLIC_ORIGIN"]),
    ]);
    const refused = expect.stringMatching(/^Not this app runtime's/);
    const reaches = {
      ownSettings: "ok",
      ownArchives: "ok",
      ownInstance: "ok",
      ownIndex: "ok",
      principal: "ok",
      person: refused,
      enroll: refused,
      settings: refused,
      vault: refused,
      index: refused,
      archives: refused,
      release: refused,
      instance: refused,
      runtime: "no binding",
      ownAddress: "ok",
      address: refused,
      free: refused,
      whoseAddress: refused,
      ownListing: "ok",
      // what it uses would count as the other's
      listedAsTheirs: refused,
      listing: refused,
      use: refused,
      limits: refused,
      named: "ok",
      nameOfKey: refused,
    };
    expect(out.aliceReaches).toEqual(reaches);
    expect(out.bobReaches).toEqual(reaches);
    expect(out.connected).toBe(true);
    const installed = out.afterInstall as { supervision: Supervision; repository: string };
    expect(installed.repository).toMatch(/^[0-9a-f]{16}$/);
    // one dynamic worker per object: the new version's, and no other
    expect(installed.supervision.code).toBe(`runtime@${installed.repository}`);
    expect(installed.supervision.workers).toEqual([`runtime@${installed.repository}`]);

    expect(out.v2).toBe("loaded v2");
    expect(out.builtinAfter).toBe("built in");
    const upgraded = out.afterUpgrade as { supervision: Supervision; repository: string };
    expect(upgraded.repository).not.toBe(installed.repository);
    expect(upgraded.supervision.workers).toEqual([`runtime@${upgraded.repository}`]);

    expect(out.needy).toMatch(/org\.example\.missing\/thing/);
    expect(out.afterNeedy).toEqual({
      supervision: expect.objectContaining({ workers: [`runtime@${upgraded.repository}`] }),
      repository: upgraded.repository,
      fragments: [BUILTIN, LOADED],
      needyArchive: [],
      v2: "loaded v2",
    });

    expect(out.broken).not.toBe("installed");
    expect(out.afterBroken).toEqual({
      supervision: expect.objectContaining({ code: `runtime@${upgraded.repository}` }),
      repository: upgraded.repository,
      fragments: [BUILTIN, LOADED],
      archive: [],
      v2: "loaded v2",
    });
    const concurrent = out.concurrent as { settled: string[]; fragments: string[]; used: string[] };
    expect(concurrent.settled).toEqual(["rejected", "fulfilled"]);
    expect(concurrent.used).toEqual([RT]);
    expect(concurrent.fragments).toEqual([BUILTIN, LOADED, OTHER]);

    const restarted = out.afterRestart as { v2: string; supervision: Supervision };
    expect(restarted.v2).toBe("loaded v2");
    expect(restarted.supervision).toMatchObject({
      code: `runtime@${upgraded.repository}`,
      starts: 1,
      workers: [`runtime@${upgraded.repository}`],
    });

    expect(out.removed).toMatch(/was removed/);
    expect(out.afterRemove).toEqual({
      supervision: expect.objectContaining({ code: "runtime@", workers: ["runtime@"] }),
      repository: "",
    });
  }, 300_000);

test("a runtime made before its application had a supervisor keeps what it stored", async () => {
  const plainRoot = new URL("./fixtures/unsupervised-app/", import.meta.url).pathname;
  const plain: HostApp = {
    ...app,
    root: plainRoot,
    ...appBuilder({ root: plainRoot, catalog, fragmentFolder: () => root }),
  };
  const data = join(tmp, "moved");
  /** `ask` on the application's Worker over the same data. */
  const on = async (
    its: HostApp,
    ask: (api: (...call: unknown[]) => Promise<unknown>) => unknown,
  ) => {
    await its.buildWorkerd({ devLogin: true });
    const host = await cellbHost(its, join(tmp, "moved-project"), data, { DEBUG_API: "1" });
    const call = viaFetch(host.fetch, devLogin(host.fetch));
    try {
      return await ask((method, ...args) => call("runtime", RT, String(method), ...args));
    } finally {
      await host.close();
    }
  };
  const stored = await on(plain, async (api) => {
    await api("create", { id: RT, owner: "alice", application: supervisedApp.id });
    await api("share", "bob", "viewer");
    return api("dump");
  });
  expect(stored).toMatchObject({ config: { owner: "alice" } });
  const known = ({ _wakes, ...rest }: Record<string, unknown>) => rest;
  for (const start of ["the first", "a later"])
    await on(app, async (api) => {
      expect(await api("supervision"), start).toMatchObject({ supervised: true });
      expect(await api("run", `${BUILTIN}/ping`, {})).toBe("built in");
      expect(known((await api("dump")) as Record<string, unknown>)).toEqual(
        known(stored as Record<string, unknown>),
      );
    });
}, 120_000);

test("under the supervisor too, a full storage refuses what a fragment keeps, until it isn't", async () => {
  await runOnHost(app, "cellb", async (run) => {
    const rt = "carol/full";
    const api = (method: string, ...args: unknown[]) => run.api("runtime", rt, method, ...args);
    const keep = (size: number) =>
      api("run", `${BUILTIN}/keep`, { size }).then(
        () => "kept",
        (e: Error) => e.message,
      );
    const limit = (limits: object) =>
      run.api("profile", PEOPLE, "hostAct", "ann", { do: "limits", limits });
    await api("create", { id: rt, owner: "carol", application: supervisedApp.id });
    await run.api("profile", PEOPLE, "hostClaim", "ann");
    await limit({ person: { storage: 1_000_000 } });
    expect(await keep(900_000)).toBe("kept");
    await api("reportUse");
    expect(await keep(900_000)).toMatch(/storage here is full/);
    await limit({});
    await api("reportUse");
    expect(await keep(900_000)).toBe("kept");
  });
}, 120_000);
