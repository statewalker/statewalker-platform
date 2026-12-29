// A disk's folder that cannot be read: renamed and deleted as the disk allows, and never copied
// empty (#792).

import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CommandToken } from "@statewalker/core.sdk";
import { afterEach, beforeEach, expect, test } from "vitest";
import { CopyTo, Delete, ListFiles, MoveTo, NewFolder, Rename } from "../src/api.js";
import { tempDir, testRuntime } from "./app.js";

let root: string;
let closed: string;
/** The administrator may read everything: the tests run as nobody then. */
const admin = process.getuid?.() === 0;
beforeEach(() => {
  if (admin) process.seteuid?.(65534);
  root = tempDir();
  closed = join(root, "closed");
  mkdirSync(closed);
});
afterEach(() => {
  for (const name of ["closed", "shut"])
    if (existsSync(join(root, name))) chmodSync(join(root, name), 0o755);
  rmSync(root, { recursive: true });
  if (admin) process.seteuid?.(0);
});
/** Commands as alice, the owner: what checks a caller's rights looks into the folder too. */
const app = async () => {
  const { h, run } = await testRuntime({
    mounts: ["notes", { name: "disk", files: { backend: "node", root } }],
  });
  const alice = await h.login("alice");
  return <A, R>(token: CommandToken<A, R>, args: A) => run(token, args, alice);
};
const CLOSED = "resource://disk/closed";

test("it is renamed and moved on its disk, and deleted when it is empty", async () => {
  writeFileSync(join(closed, "a.md"), "a");
  const run = await app();
  chmodSync(closed, 0);
  await run(Rename, { uri: CLOSED, name: "shut" });
  chmodSync(join(root, "shut"), 0o755);
  expect(existsSync(join(root, "shut/a.md"))).toBe(true);

  mkdirSync(closed, 0);
  await run(Delete, { uri: CLOSED, confirm: false });
  expect(existsSync(closed)).toBe(false);
});

test("copied or moved to another storage, it is refused, and makes no empty folder there", async () => {
  writeFileSync(join(closed, "a.md"), "a");
  const run = await app();
  await run(NewFolder, { uri: "resource://notes", name: "to" });
  chmodSync(closed, 0);
  for (const token of [CopyTo, MoveTo])
    await expect(run(token, { from: [CLOSED], to: "resource://notes/to" })).rejects.toThrow(
      `Cannot copy ${CLOSED} to resource://notes/to/closed`,
    );
  expect((await run(ListFiles, { uri: "resource://notes/to" })).entries).toEqual([]);
  chmodSync(closed, 0o755);
  expect(existsSync(join(closed, "a.md"))).toBe(true);
});
