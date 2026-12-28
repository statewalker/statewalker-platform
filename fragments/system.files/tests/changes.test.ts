// The project change stream (statewalker-root#857, ADR projects-natures-builders-and-history 8),
// through the test application's commands: writes inside the runtime are reported at once;
// changes from outside come from the host's watcher (fs.watch on Node) while the project is
// watched, else from a scan by size and modification time; each caller reads only what they see.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { registerFilesBackend } from "@statewalker/core.sdk/files";
import { NodeFilesApi } from "@statewalker/webrun-files-node";
import { expect, test } from "vitest";
import { type ChangeBatch, Changes, Reconnect, WatchFiles, WriteFile } from "../src/api.js";
import { RT, tempDir, testRuntime, until } from "./app.js";

const uris = (batches: ChangeBatch[]) => batches.flatMap((b) => b.uris);

test("a write inside the runtime is reported at once, in one batch", async () => {
  const { run } = await testRuntime();
  const { seq } = await run(Changes, {});
  await run(WriteFile, { uri: "resource://notes/a.md", text: "# A" });
  const { batches } = await run(Changes, { since: seq });
  expect(batches).toEqual([{ seq: seq + 1, origin: "runtime", uris: ["resource://notes/a.md"] }]);
});

test("a file written outside a watched node storage arrives from fs.watch", async () => {
  const root = tempDir();
  const { run } = await testRuntime({
    mounts: [{ name: "disk", files: { backend: "node", root } }],
  });
  expect(await run(WatchFiles, { uri: "resource://disk" })).toEqual({ watching: "watcher" });
  const { seq } = await run(Changes, {});
  writeFileSync(join(root, "outside.md"), "# Outside");
  const read = await until(
    () => run(Changes, { since: seq }),
    (r) => uris(r.batches).includes("resource://disk/outside.md"),
  );
  expect(read.batches).toContainEqual({
    seq: expect.any(Number),
    origin: "outside",
    uris: ["resource://disk/outside.md"],
  });
});

test("a second mount watching the same storage keeps the outside changes waiting for the first (#538's gate)", async () => {
  const root = tempDir();
  // the first mount's own poll waits a minute, so the second mount's first poll reads the change
  const { run } = await testRuntime({
    mounts: [
      { name: "one", files: { backend: "node", root } },
      { name: "two", files: { backend: "node", root } },
    ],
    settings: { "system.files/scan-interval": 60_000 },
  });
  expect(await run(WatchFiles, { uri: "resource://one" })).toEqual({ watching: "watcher" });
  const { seq } = await run(Changes, {});
  writeFileSync(join(root, "outside.md"), "# Outside");
  await new Promise((r) => setTimeout(r, 300)); // the host's watcher has seen it
  expect(await run(WatchFiles, { uri: "resource://two" })).toEqual({ watching: "watcher" });
  const read = await until(
    () => run(Changes, { since: seq }),
    (r) => uris(r.batches).includes("resource://one/outside.md"),
    1000,
  );
  expect(uris(read.batches)).toContain("resource://one/outside.md");
  expect(uris(read.batches)).toContain("resource://two/outside.md");
});

test("a storage with no watcher is scanned by size and mtime while watched, not after", async () => {
  const root = tempDir();
  writeFileSync(join(root, "old.md"), "old");
  const { run } = await testRuntime({
    mounts: [{ name: "bucket", files: { backend: "unwatched", root } }],
  });
  expect(await run(WatchFiles, { uri: "resource://bucket" })).toEqual({ watching: "scan" });
  const { seq } = await run(Changes, {});
  writeFileSync(join(root, "new.md"), "new");
  writeFileSync(join(root, "old.md"), "changed, longer");
  const read = await until(
    () => run(Changes, { since: seq }),
    (r) => uris(r.batches).length >= 2,
  );
  expect(uris(read.batches).sort()).toEqual([
    "resource://bucket/new.md",
    "resource://bucket/old.md",
  ]);
  // closed: no more scans
  expect(await run(WatchFiles, { uri: "resource://bucket", open: false })).toEqual({
    watching: "none",
  });
  const after = (await run(Changes, {})).seq;
  writeFileSync(join(root, "later.md"), "later");
  await new Promise((r) => setTimeout(r, 200));
  expect((await run(Changes, { since: after })).batches).toEqual([]);
});

test("each caller reads only the changes of what they see", async () => {
  const { h, run, api } = await testRuntime();
  await api("share", "bob", "editor");
  await api("setRules", [{ path: "resource://notes/private", mode: "hidden", user: "bob" }]);
  const bob = await h.login("bob");
  const { seq } = await run(Changes, {});
  await run(WriteFile, { uri: "resource://notes/private/plan.md", text: "secret" });
  await run(WriteFile, { uri: "resource://notes/open.md", text: "open" });
  expect(uris((await run(Changes, { since: seq })).batches)).toEqual([
    "resource://notes/private/plan.md",
    "resource://notes/open.md",
  ]);
  expect(uris((await run(Changes, { since: seq }, bob)).batches)).toEqual([
    "resource://notes/open.md",
  ]);
  expect(RT).toBe("alice/files");
});

test("a watched storage out of reach at Reconnect is watched again once it answers", async () => {
  const root = tempDir();
  let reachable = true;
  registerFilesBackend("comes-and-goes", () => {
    if (!reachable) throw new Error("out of reach");
    return new NodeFilesApi({ rootDir: root });
  });
  const { run } = await testRuntime({
    mounts: [{ name: "away", files: { backend: "comes-and-goes", root } }],
  });
  expect(await run(WatchFiles, { uri: "resource://away" })).toEqual({ watching: "scan" });
  reachable = false;
  expect(await run(Reconnect, { name: "away" })).toMatchObject({ status: { ok: false } });
  reachable = true;
  expect(await run(Reconnect, { name: "away" })).toMatchObject({ status: { ok: true } });
  await new Promise((r) => setTimeout(r, 200)); // the scan's baseline
  const { seq } = await run(Changes, {});
  writeFileSync(join(root, "new.md"), "new");
  const read = await until(
    () => run(Changes, { since: seq }),
    (r) => uris(r.batches).includes("resource://away/new.md"),
  );
  expect(uris(read.batches)).toContain("resource://away/new.md");
});
