// The app runtime's supervisor (statewalker/statewalker-root#982; ADR
// generic-fragment-do-and-run-time-loaded-code point 3) on workerd: the runtime's code is ONE
// dynamic worker per repository version, `runtime@<repository version>`, from the host release's
// runtime modules (buildRuntimeRelease) and the runtime halves of the archives it installed. A
// fragment found only in the archive store installs into a running app runtime and answers its
// commands with no restart of the host; an upgrade runs the new version's code; a fragment whose
// requirements nothing meets is refused once its code is loaded, and the runtime stays on its
// previous code; a removed fragment's command fails as `contribution-removed`; the supervisor holds
// one dynamic worker throughout, and a woken object starts on its repository's code.
//
// CellB waits for statewalker/cellb.dev#500 (a facet's abort keeps the old class) and #501 (the
// browser loader links no bare import).

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { StoredArchive } from "@statewalker/core.app-runtime";
import { afterAll, expect, test } from "vitest";
import { type HostApp, runOnHost } from "../src/hosts/index.js";
import { appBuilder, buildFragmentArchive, RELEASE_SPECIFIERS } from "../src/index.js";
import { BUILTIN, catalog, supervisedApp } from "./fixtures/supervised-app/catalog.js";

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
const LOADED = "org.example.loaded";
const NEEDY = "org.example.needy";

// copies live beside the fixtures, so their bare imports resolve in the workspace
const tmp = mkdtempSync(join(root, ".fragments-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/** The fragment `name` of the fixture built alone, at `version`, with its answer changed. */
async function archiveOf(name: string, version: string, answer?: string): Promise<StoredArchive> {
  const dir = join(tmp, `${name}-${version}`);
  cpSync(join(root, "fragments", name), dir, { recursive: true });
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ ...pkg, version }));
  if (answer) {
    const index = join(dir, "src", "index.ts");
    writeFileSync(index, readFileSync(index, "utf8").replace("loaded v1", answer));
  }
  const { manifest, dir: out } = await buildFragmentArchive(dir, { shared: RELEASE_SPECIFIERS });
  const files: Record<string, string> = {};
  for (const half of Object.values(manifest.halves))
    if (half) files[half.file] = readFileSync(join(out, half.file), "utf8");
  return { manifest, files };
}

type Supervision = { supervised: boolean; code: string; starts: number; workers: string[] };

test("on workerd: a fragment from the store installs, upgrades and leaves a running runtime", async () => {
  const v1 = await archiveOf("loaded", "1.0.0");
  const v2 = await archiveOf("loaded", "1.1.0", "loaded v2");
  const needy = await archiveOf("needy", "1.0.0");
  const out: Record<string, unknown> = {};
  await runOnHost(app, "workerd", async (run) => {
    const api = (method: string, ...args: unknown[]) => run.api("runtime", RT, method, ...args);
    const hello = () => api("run", `${LOADED}/hello`, {});
    const supervision = async () => (await api("supervision")) as Supervision;
    const repository = async () => ((await api("describe")) as { repository: string }).repository;

    await api("create", { id: RT, owner: "alice", application: supervisedApp.id });
    out.builtin = await api("run", `${BUILTIN}/ping`, {});
    out.start = await supervision();

    const h1 = ((await api("uploadArchive", v1)) as { hash: string }).hash;
    out.installed = await api("install", LOADED);
    out.v1 = await hello();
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
  expect(out.start).toMatchObject({ supervised: true, code: "runtime@", workers: ["runtime@"] });
  expect(out.installed).toEqual([BUILTIN, LOADED]);
  expect(out.v1).toBe("loaded v1");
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
