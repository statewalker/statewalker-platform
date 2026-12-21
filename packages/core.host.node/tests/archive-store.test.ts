// The archive store and repository versions (statewalker/statewalker-root#980; ADR
// generic-fragment-do-and-run-time-loaded-code point 5): archives uploaded at run time, checked by
// their hashes, listed and read by fragment id and hash; install, upgrade and remove change the
// runtime configuration's resolved section and its repository version, with no rebuild; an
// archive a runtime has installed can't be removed. On the in-process host; the devkit's
// tests/archive-store.test.ts runs the same on workerd and CellB on Node.

import { createHash } from "node:crypto";
import { type StoredArchive, toFormat2 } from "@statewalker/core.app-runtime";
import { command, commandToken, defineFragment } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { testApplication } from "../src/testing.js";

const ID = "org.example.counted";
const Ping = commandToken<Record<string, never>, string>(`${ID}/ping`, { access: "read" });
const counted = defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Counted",
  contributes: () => [command(Ping, async () => "pong", "Ping")],
});

const hash16 = (code: string) => createHash("sha256").update(code).digest("hex").slice(0, 16);
/** An archive as the devkit's buildFragmentArchive writes it, made by hand. */
function archive(id: string, version: string, code: string): StoredArchive {
  const hash = hash16(code);
  const half = { file: `runtime.${hash}.js`, hash, imports: ["@statewalker/core.kernel"] };
  return {
    manifest: { id, version, package: "@example/counted", halves: { runtime: half, server: half } },
    files: { [half.file]: code },
  };
}
const v1 = archive(ID, "1.0.0", "export default { id: 'org.example.counted', v: 1 };");
const v2 = archive(ID, "1.1.0", "export default { id: 'org.example.counted', v: 2 };");

test("an archive is uploaded with its hashes checked, then listed and read by id and hash", async () => {
  const app = await testApplication([], { offered: [counted] });
  const stored = (await app.call("uploadArchive", v1)) as { id: string; hash: string };
  expect(stored).toMatchObject({ id: ID, version: "1.0.0" });
  expect(stored.hash).toMatch(/^[0-9a-f]{16}$/);
  // the same archive again is the same entry
  expect(await app.call("uploadArchive", v1)).toEqual(stored);
  const listed = (await app.call("archives")) as { id: string; hash: string; runtimes: string[] }[];
  expect(listed).toEqual([{ id: ID, version: "1.0.0", hash: stored.hash, runtimes: [] }]);
  expect(await app.host.api("store", "host", "get", ID, stored.hash)).toEqual(v1);

  // a module whose bytes don't match its hash, or a half without its module, is refused
  const tampered = structuredClone(v1);
  const file = v1.manifest.halves.runtime.file;
  tampered.files[file] = `${tampered.files[file]} // changed`;
  await expect(app.call("uploadArchive", tampered)).rejects.toThrow(/hash/);
  const missing = structuredClone(v1);
  missing.files = {};
  await expect(app.call("uploadArchive", missing)).rejects.toThrow(new RegExp(file));
  await app.host.close();
}, 60_000);

test("install, upgrade and remove change the resolved section and the repository version", async () => {
  const app = await testApplication([], { offered: [counted] });
  const describe = async () =>
    (await app.call("describe")) as {
      formatVersion: number;
      resolved?: Record<string, { version: string; archive: string }>;
      repository: string;
    };
  expect(await describe()).toMatchObject({ formatVersion: 3, resolved: {}, repository: "" });

  const h1 = ((await app.call("uploadArchive", v1)) as { hash: string }).hash;
  await app.call("install", ID);
  const installed = await describe();
  expect(installed.resolved).toEqual({ [ID]: { version: "1.0.0", archive: h1 } });
  expect(installed.repository).toMatch(/^[0-9a-f]{16}$/);
  expect(await app.run(Ping)).toBe("pong");

  const h2 = ((await app.call("uploadArchive", v2)) as { hash: string }).hash;
  await app.call("upgradeFragment", ID);
  const upgraded = await describe();
  expect(upgraded.resolved).toEqual({ [ID]: { version: "1.1.0", archive: h2 } });
  expect(upgraded.repository).not.toBe(installed.repository);
  expect(await app.call("archives")).toEqual([
    { id: ID, version: "1.0.0", hash: h1, runtimes: [] },
    { id: ID, version: "1.1.0", hash: h2, runtimes: [app.runtime] },
  ]);

  await app.call("remove", ID);
  expect(await describe()).toMatchObject({ resolved: {}, repository: "" });
  expect(await app.call("archives")).toEqual([
    { id: ID, version: "1.0.0", hash: h1, runtimes: [] },
    { id: ID, version: "1.1.0", hash: h2, runtimes: [] },
  ]);
  await app.host.close();
}, 60_000);

test("an archive an app runtime has installed can't be removed; the refusal names the runtimes", async () => {
  const app = await testApplication([], { offered: [counted] });
  const h1 = ((await app.call("uploadArchive", v1)) as { hash: string }).hash;
  await app.call("install", ID);
  await expect(app.call("removeArchive", ID, h1)).rejects.toThrow(
    new RegExp(`${ID}@${h1}.*${app.runtime}`),
  );
  await app.call("remove", ID);
  await app.call("removeArchive", ID, h1);
  expect(await app.call("archives")).toEqual([]);
  await app.host.close();
}, 60_000);

test("consent and resolution are unchanged; a fragment this host can't run yet is refused", async () => {
  const app = await testApplication([], { offered: [counted] });
  await app.call("uploadArchive", v1);
  // a blocked fragment stays blocked, archive or not
  await app.call("consent", ID, "block");
  await expect(app.call("install", ID)).rejects.toThrow(/blocked/);
  await app.call("consent", ID, "allow");
  // without an archive in the store, a catalog fragment installs as it always did
  const plain = defineFragment({ id: "org.example.plain", version: "1.0.0", title: "Plain" });
  const other = await testApplication([], { offered: [plain] });
  await other.call("install", plain.id);
  expect(await other.call("describe")).toMatchObject({ resolved: {}, repository: "" });
  // an archive of a fragment the host's catalog doesn't have: it needs the runtime supervisor
  await app.call("uploadArchive", archive("org.example.elsewhere", "1.0.0", "export default {};"));
  await expect(app.call("install", "org.example.elsewhere")).rejects.toThrow(/supervisor/);
  await app.host.close();
  await other.host.close();
}, 60_000);

test("a format-2 configuration migrates forward: an empty resolved section is the compiled-in catalog", async () => {
  const app = await testApplication([], { offered: [counted] });
  const exported = (await app.call("exportRuntime")) as Record<string, unknown>;
  const name = `${app.runtime}-old`;
  await app.host.api("runtime", name, "importRuntime", {
    id: name,
    owner: app.runtime.split("/")[0],
    bundle: { ...exported, formatVersion: 2 },
  });
  expect(await app.host.api("runtime", name, "describe")).toMatchObject({
    formatVersion: 3,
    resolved: {},
    repository: "",
  });
  await app.host.close();
}, 60_000);

test("rollback: a format-3 configuration with an empty resolved section has a format-2 form", async () => {
  // the previous release (format 2) refuses a newer document; this is the form to restore for it,
  // and it migrates forward again to the same configuration
  const app = await testApplication([], { offered: [counted] });
  const config = (await app.host.api("runtime", app.runtime, "dump")) as {
    config: { formatVersion: number; resolved: object };
  };
  const old = toFormat2(config.config);
  expect(old.formatVersion).toBe(2);
  expect("resolved" in old).toBe(false);
  const name = `${app.runtime}-back`;
  await app.host.api("runtime", name, "importRuntime", {
    id: name,
    owner: app.runtime.split("/")[0],
    bundle: { ...old, settings: { workspace: {} } },
  });
  expect(await app.host.api("runtime", name, "describe")).toMatchObject({
    formatVersion: 3,
    resolved: {},
  });
  // with fragments from the store there is no format-2 form: the previous release can't run them
  await app.call("uploadArchive", v1);
  await app.call("install", ID);
  const installed = (await app.host.api("runtime", app.runtime, "dump")) as {
    config: { formatVersion: number; resolved: object };
  };
  expect(() => toFormat2(installed.config)).toThrow(/archive store.*org\.example\.counted/);
  await app.host.close();
}, 60_000);
