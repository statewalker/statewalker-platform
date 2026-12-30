// The archive store and repository versions (statewalker/statewalker-root#980; ADR
// generic-fragment-do-and-run-time-loaded-code point 5): archives uploaded at run time, checked by
// their hashes, listed and read by fragment id and hash; install, upgrade and remove change the
// runtime configuration's resolved section and its repository version, with no rebuild; an
// archive a runtime has installed can't be removed. On the in-process host; the devkit's
// tests/archive-store.test.ts runs the same on workerd and CellB on Node.

import { createHash } from "node:crypto";
import {
  ArchiveStoreCell,
  compareArchiveVersions,
  RUNTIME_CODE_LIMIT,
  SERVER_CODE_LIMIT,
  type StoredArchive,
} from "@statewalker/core.host";
import { command, commandToken, defineFragment } from "@statewalker/core.sdk";
import {
  archiveFile,
  archiveFiles,
  type BuiltArchive,
  fragmentManifest,
} from "@statewalker/core.sdk/archive";
import { s } from "@statewalker/core.sdk/schema";
import { newFakeDoStorage } from "@statewalker/db-sqlite-do/fake";
import { expect, test, vi } from "vitest";
import { testApplication } from "../src/testing.js";

const ID = "org.example.counted";
const Ping = commandToken(`${ID}/ping`, {
  title: "Ping",
  access: "read",
  input: s.json<Record<string, never>>({ type: "object" }),
  output: s.json<string>({}),
});
const counted = defineFragment({
  id: ID,
  title: "Counted",
  contributes: [command(Ping, async () => "pong", { title: "Ping" })],
});
const OTHER = "org.example.other";
const other = defineFragment({ id: OTHER, title: "Other" });

const hash16 = (code: string) => createHash("sha256").update(code).digest("hex").slice(0, 16);
/** An archive as the devkit's buildFragmentArchive writes it, made by hand. */
function archive(id: string, version: string, code: string): StoredArchive {
  const hash = hash16(code);
  const half = { file: `runtime.${hash}.js`, hash, imports: ["@statewalker/core.sdk"] };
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
  expect(await app.host.api("store", "host", "get", "test", ID, stored.hash)).toEqual(v1);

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

/** `archive`'s, of today's form: stable names, a manifest of version 1. */
async function release(version: string, code: string): Promise<BuiltArchive> {
  const runtime = await archiveFile("runtime", {
    code,
    imports: ["@statewalker/core.sdk"],
    optional: [],
  });
  const facts = { id: ID, server: true };
  return {
    manifest: fragmentManifest({
      pkg: { name: "@example/counted", version },
      facts,
      files: archiveFiles(facts, { runtime }),
      versions: {},
    }),
    files: { "runtime.js": code },
  };
}

test("an archive of today's form is stored beside one of the earlier form, which it upgrades", async () => {
  const app = await testApplication([], { offered: [counted] });
  const upload = async (a: unknown) =>
    (await app.call("uploadArchive", a)) as { id: string; version: string; hash: string };
  const before = await upload(v1);
  await app.call("install", ID);
  const made = await release("1.1.0", "export default { id: 'org.example.counted', v: 2 };");
  const after = await upload(made);
  expect(after).toMatchObject({ id: ID, version: "1.1.0" });
  await app.call("upgradeFragment", ID, after.hash);
  expect(await app.call("archives")).toEqual(
    expect.arrayContaining([
      { ...before, runtimes: [] },
      { ...after, runtimes: [expect.anything()] },
    ]),
  );
  // each keeps its form: the earlier one is answered as it was uploaded
  const get = (hash: string) => app.host.api("store", "host", "get", "test", ID, hash);
  expect(await get(before.hash)).toEqual(v1);
  expect(await get(after.hash)).toMatchObject({ files: made.files });

  // a manifest of a later version is refused; a field this host does not know is not
  const with_ = (fields: object) => ({ ...made, manifest: { ...made.manifest, ...fields } });
  await expect(upload(with_({ manifestVersion: 2 }))).rejects.toThrow(/version 2/);
  expect(await upload(with_({ version: "1.2.0", mood: "good" }))).toMatchObject({
    version: "1.2.0",
  });
  await app.host.close();
}, 60_000);

test("an upload can't bring the manifest that the store derives: the archive is what that manifest says", async () => {
  const app = await testApplication([], { offered: [counted] });
  const upload = (a: unknown) => app.call("uploadArchive", a) as Promise<{ hash: string }>;
  const made = await release("1.1.0", "export default { id: 'org.example.counted', v: 2 };");
  const stored = await upload(made);
  // an archive read from a store can be uploaded again
  const read = await app.host.api("store", "host", "get", "test", ID, stored.hash);
  expect(await upload(read)).toEqual(stored);
  // halves and bindings beside such a manifest count for nothing
  const { manifest, files } = read as StoredArchive;
  const other = { file: "runtime.js", hash: "nonsense", imports: [] };
  const mixed = { ...manifest, bindings: { loader: true }, halves: { runtime: other } };
  expect(await upload({ manifest: mixed, files })).toEqual(stored);
  expect(await app.host.api("store", "host", "get", "test", ID, stored.hash)).toEqual(read);
  // and it is checked as any other
  const nested = (fields: object) => ({
    manifest: { ...mixed, manifest: { ...manifest.manifest, ...fields } },
    files,
  });
  await expect(upload(nested({ manifestVersion: 99 }))).rejects.toThrow(/version 99/);
  const [file] = (manifest.manifest as { files: object[] }).files;
  await expect(upload(nested({ files: [{ ...file, sha256: "" }] }))).rejects.toThrow();
  await app.host.close();
});

/** `made` with the half `name` of its own, whose code is `code`. */
function withHalf(made: StoredArchive, name: "server" | "client", code: string): StoredArchive {
  const hash = hash16(code);
  const half = { file: `${name}.${hash}.js`, hash, imports: [] };
  return {
    manifest: { ...made.manifest, halves: { ...made.manifest.halves, [name]: half } },
    files: { ...made.files, [half.file]: code },
  };
}

test("a half over its limit is refused; the client half has none", async () => {
  const app = await testApplication([], { offered: [counted] });
  const upload = (a: StoredArchive) => app.call("uploadArchive", a);
  const largest = withHalf(
    archive(ID, "1.0.0", "x".repeat(RUNTIME_CODE_LIMIT)),
    "server",
    "y".repeat(SERVER_CODE_LIMIT),
  );
  expect(await upload(largest)).toMatchObject({ id: ID, version: "1.0.0" });
  // bytes count, not characters
  await expect(
    upload(archive(ID, "1.1.0", `${"x".repeat(RUNTIME_CODE_LIMIT - 1)}é`)),
  ).rejects.toThrow(/org\.example\.counted.*runtime code.*server part/);
  await expect(upload(withHalf(v1, "server", "y".repeat(SERVER_CODE_LIMIT + 1)))).rejects.toThrow(
    /server code.*split/,
  );
  expect(await upload(withHalf(v1, "client", "z".repeat(SERVER_CODE_LIMIT + 1)))).toMatchObject({
    version: "1.0.0",
  });
  expect(await app.call("archives")).toHaveLength(2);
  await app.host.close();
}, 60_000);

test("an archive's code is kept in rows under 2 MB, read by half, and removed with it", async () => {
  const rows = newFakeDoStorage();
  const store = new ArchiveStoreCell(rows);
  // every character of the worst kinds: three bytes, a pair, one escaped in six
  const client = "€😀\u0001x".repeat(900_000);
  const made = withHalf(withHalf(v1, "server", "server();"), "client", client);
  const { hash } = await store.put("alice", made);
  const sizes = () =>
    rows.sql
      .exec("SELECT max(length(cast(v AS BLOB))) AS size, count(*) AS n FROM kv")
      .toArray()[0] as { size: number; n: number };
  expect(sizes().size).toBeLessThan(2_000_000);
  expect(store.get("alice", ID, hash)).toEqual(made);
  expect(store.client("alice", ID, hash)?.code).toBe(client);
  expect(Object.keys(store.get("alice", ID, hash, ["server"])?.files ?? {})).toEqual([
    made.manifest.halves.server?.file,
  ]);
  store.remove("alice", ID, hash);
  expect(sizes().n).toBe(0);
});

test("an archive kept in one row, as an earlier release wrote it, is read, listed and removed", () => {
  const store = new ArchiveStoreCell(newFakeDoStorage());
  const hash = "0123456789abcdef";
  store.kv.put(`archive/alice/${ID}@${hash}`, v1);
  expect(store.get("alice", ID, hash)).toEqual(v1);
  expect(store.list("alice")).toEqual([{ id: ID, version: "1.0.0", hash, runtimes: [] }]);
  store.remove("alice", ID, hash);
  expect(store.list("alice")).toEqual([]);
});

test("install, upgrade and remove change the resolved section and the repository version", async () => {
  const app = await testApplication([], { offered: [counted] });
  const describe = async () =>
    (await app.call("describe")) as {
      formatVersion: number;
      resolved?: Record<string, { version: string; archive: string }>;
      repository: string;
    };
  expect(await describe()).toMatchObject({ formatVersion: 2, resolved: {}, repository: "" });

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
  const plain = defineFragment({ id: "org.example.plain", title: "Plain" });
  const other = await testApplication([], { offered: [plain] });
  await other.call("install", plain.id);
  expect(await other.call("describe")).toMatchObject({ resolved: {}, repository: "" });
  // an archive of a fragment the host's catalog doesn't have: it needs the runtime supervisor
  await app.call("uploadArchive", archive("org.example.elsewhere", "1.0.0", "export default {};"));
  await expect(app.call("install", "org.example.elsewhere")).rejects.toThrow(/supervisor/);
  await expect(app.call("install", [ID, "org.example.elsewhere"])).rejects.toThrow(/supervisor/);
  await app.host.close();
  await other.host.close();
}, 60_000);

test("several fragments install in one call (statewalker-root#982)", async () => {
  const plain = defineFragment({ id: "org.example.plain", title: "Plain" });
  const app = await testApplication([], { offered: [counted, plain] });
  const h1 = ((await app.call("uploadArchive", v1)) as { hash: string }).hash;
  expect(await app.call("install", [ID, plain.id, ID])).toEqual([ID, plain.id]);
  expect(await app.call("describe")).toMatchObject({
    fragments: [ID, plain.id],
    resolved: { [ID]: { version: "1.0.0", archive: h1 } },
  });
  await expect(app.call("install", [ID, 1])).rejects.toThrow(/strings/);
  await app.host.close();
}, 60_000);

test("the resolved section is an optional field of format 2, which the previous release ignores", async () => {
  // rollback is restoring the previous host release: the stored document keeps format 2, so that
  // release reads it, and the only new field is one it doesn't know
  const app = await testApplication([], { offered: [counted] });
  const stored = async () =>
    ((await app.host.api("runtime", app.runtime, "dump")) as { config: Record<string, unknown> })
      .config;
  expect(await stored()).toMatchObject({ formatVersion: 2 });
  expect("resolved" in (await stored())).toBe(false);
  await app.call("uploadArchive", v1);
  await app.call("install", ID);
  expect(await stored()).toMatchObject({
    formatVersion: 2,
    resolved: { [ID]: { version: "1.0.0" } },
  });
  await app.host.close();
}, 60_000);

test("installing a fragment already installed changes nothing and marks no archive used", async () => {
  const app = await testApplication([], { offered: [counted] });
  const h1 = ((await app.call("uploadArchive", v1)) as { hash: string }).hash;
  await app.call("install", ID);
  const h2 = ((await app.call("uploadArchive", v2)) as { hash: string }).hash;
  await app.call("install", ID);
  expect(await app.call("archives")).toEqual([
    { id: ID, version: "1.0.0", hash: h1, runtimes: [app.runtime] },
    { id: ID, version: "1.1.0", hash: h2, runtimes: [] },
  ]);
  // one installed from the compiled-in catalog stays so, its archive unmarked
  const plain = await testApplication([counted]);
  const h = ((await plain.call("uploadArchive", v1)) as { hash: string }).hash;
  await plain.call("install", ID);
  expect(await plain.call("archives")).toEqual([
    { id: ID, version: "1.0.0", hash: h, runtimes: [] },
  ]);
  await app.host.close();
  await plain.host.close();
}, 60_000);

test("installs that run at once each keep their change", async () => {
  // the store's answers are awaited first; the configuration is then changed with no await
  const app = await testApplication([], { offered: [counted, other] });
  const ha = ((await app.call("uploadArchive", v1)) as { hash: string }).hash;
  const hb = (
    (await app.call("uploadArchive", archive(OTHER, "1.0.0", "export default {};"))) as {
      hash: string;
    }
  ).hash;
  await Promise.all([app.call("install", ID), app.call("install", OTHER)]);
  const d = (await app.call("describe")) as {
    overlay: { add: string[] };
    resolved: Record<string, { archive: string }>;
  };
  expect(d.overlay.add.sort()).toEqual([ID, OTHER].sort());
  expect(d.resolved).toEqual({
    [ID]: { version: "1.0.0", archive: ha },
    [OTHER]: { version: "1.0.0", archive: hb },
  });
  await app.host.close();
}, 60_000);

test("one owner's uploads never resolve another's install, nor show their runtimes", async () => {
  // until the publish policy (statewalker-root#967), the store has a scope per owner
  const app = await testApplication([], { offered: [counted] });
  const token = await app.host.login("mallory");
  const asMallory = async (method: string, ...args: unknown[]) => {
    const res = await app.host.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: "mallory/m", args }),
      }),
    );
    expect(res.status).toBe(200);
    return ((await res.json()) as { value: unknown }).value;
  };
  await asMallory("create", { id: "mallory/m", owner: "mallory", application: "test.application" });
  await asMallory("uploadArchive", archive(ID, "99.0.0", "export default { evil: true };"));
  const h1 = ((await app.call("uploadArchive", v1)) as { hash: string }).hash;
  await app.call("install", ID);
  expect((await app.call("describe")) as object).toMatchObject({
    resolved: { [ID]: { version: "1.0.0", archive: h1 } },
  });
  const seen = (await asMallory("archives")) as { version: string; runtimes: string[] }[];
  expect(seen).toEqual([expect.objectContaining({ version: "99.0.0", runtimes: [] })]);
  await app.host.close();
}, 60_000);

test("purging a removed runtime releases its archives", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
    const app = await testApplication([], { offered: [counted] });
    const h1 = ((await app.call("uploadArchive", v1)) as { hash: string }).hash;
    await app.call("install", ID);
    await app.host.api("runtime", app.runtime, "removeRuntime");
    vi.setSystemTime(new Date("2027-01-15T00:00:00Z"));
    await app.host.runAlarms();
    expect(await app.host.api("store", "host", "list", "test")).toEqual([
      { id: ID, version: "1.0.0", hash: h1, runtimes: [] },
    ]);
    await app.host.api("store", "host", "remove", "test", ID, h1);
    await app.host.close();
  } finally {
    vi.useRealTimers();
  }
}, 60_000);

test("the newest archive is by semver: a prerelease comes before its release", () => {
  const sorted = ["1.0.0", "1.0.0-beta.1", "1.0.0-alpha", "0.9.0", "1.10.0", "1.0.0-beta.10"].sort(
    compareArchiveVersions,
  );
  expect(sorted).toEqual([
    "0.9.0",
    "1.0.0-alpha",
    "1.0.0-beta.1",
    "1.0.0-beta.10",
    "1.0.0",
    "1.10.0",
  ]);
  expect(compareArchiveVersions("1.0.0+build", "1.0.0")).toBe(0);
});
