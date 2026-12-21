// The archive store and repository versions on the Worker hosts (statewalker/statewalker-root#980):
// the same steps as core.host.node's tests/archive-store.test.ts, on workerd and on CellB on Node,
// through the runtime's JSON API. The test application (tests/fixtures/store-app) binds the
// store as STORE; an archive is uploaded, installed, upgraded, refused removal while installed,
// kept across a restart of the host, and released by the fragment's removal.

import { createHash } from "node:crypto";
import type { StoredArchive } from "@statewalker/core.app-runtime";
import { expect, test } from "vitest";
import { type HostApp, runOnHost } from "../src/hosts/index.js";
import { appBuilder } from "../src/index.js";
import { catalog, ID, Ping, storeApp } from "./fixtures/store-app/catalog.js";

const root = new URL("./fixtures/store-app/", import.meta.url).pathname;
const app: HostApp = {
  root,
  name: "store-app",
  catalog,
  ...appBuilder({ root, catalog, fragmentFolder: () => root }),
};
const RT = "alice/store";

const hash16 = (code: string) => createHash("sha256").update(code).digest("hex").slice(0, 16);
function archive(version: string, code: string): StoredArchive {
  const hash = hash16(code);
  const half = { file: `runtime.${hash}.js`, hash, imports: ["@statewalker/core.kernel"] };
  return {
    manifest: {
      id: ID,
      version,
      package: "@example/counted",
      halves: { runtime: half, server: half },
    },
    files: { [half.file]: code },
  };
}

const scenario = async (host: "workerd" | "cellb") => {
  const out: Record<string, unknown> = {};
  await runOnHost(app, host, async (run) => {
    const api = (method: string, ...args: unknown[]) => run.api("runtime", RT, method, ...args);
    await api("create", { id: RT, owner: "alice", application: storeApp.id });
    const h1 = (
      (await api("uploadArchive", archive("1.0.0", "export default 1;"))) as { hash: string }
    ).hash;
    const tampered = archive("1.0.0", "export default 1;");
    tampered.files[tampered.manifest.halves.runtime.file] = "export default 2;";
    out.tampered = await api("uploadArchive", tampered).then(
      () => "accepted",
      (e: Error) => e.message,
    );
    await api("install", ID);
    out.ping = await run.api("runtime", RT, "run", Ping.id, {});
    const d1 = (await api("describe")) as { resolved: unknown; repository: string };
    out.installed = d1.resolved;
    const h2 = (
      (await api("uploadArchive", archive("1.1.0", "export default 2;"))) as { hash: string }
    ).hash;
    await api("upgradeFragment", ID);
    const d2 = (await api("describe")) as { resolved: unknown; repository: string };
    out.upgraded = d2.resolved;
    out.repositoryChanged = d1.repository !== d2.repository && /^[0-9a-f]{16}$/.test(d2.repository);
    out.removeInstalled = await api("removeArchive", ID, h2).then(
      () => "removed",
      (e: Error) => e.message,
    );
    // the store is a Durable Object: it outlives a restart of the host
    await run.restart();
    out.afterRestart = await api("archives");
    await api("remove", ID);
    await api("removeArchive", ID, h2);
    out.end = { describe: await api("describe"), archives: await api("archives") };
    out.hashes = { h1, h2 };
  });
  return out;
};

for (const host of ["workerd", "cellb"] as const)
  test(`on ${host}: upload, install, upgrade and remove through the archive store`, async () => {
    const r = await scenario(host);
    const { h1, h2 } = r.hashes as { h1: string; h2: string };
    expect(r.tampered).toMatch(/doesn't match its hash/);
    expect(r.ping).toBe("pong");
    expect(r.installed).toEqual({ [ID]: { version: "1.0.0", archive: h1 } });
    expect(r.upgraded).toEqual({ [ID]: { version: "1.1.0", archive: h2 } });
    expect(r.repositoryChanged).toBe(true);
    expect(r.removeInstalled).toMatch(new RegExp(`${ID}@${h2}.*${RT}`));
    expect(r.afterRestart).toEqual([
      { id: ID, version: "1.0.0", hash: h1, runtimes: [] },
      { id: ID, version: "1.1.0", hash: h2, runtimes: [RT] },
    ]);
    expect(r.end).toMatchObject({
      describe: { formatVersion: 2, resolved: {}, repository: "" },
      archives: [{ id: ID, version: "1.0.0", hash: h1, runtimes: [] }],
    });
  }, 300_000);
