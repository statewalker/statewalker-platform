// The "node" backend over a folder that may not be read: asked for all that is under it, it fails
// instead of answering nothing (statewalker-platform#792).

import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "../src/backends.js";
import { type BackendContext, openFiles } from "@statewalker/core.sdk/files";
import type { FilesApi } from "@statewalker/webrun-files";
import { afterEach, beforeEach, expect, test } from "vitest";

let dir: string;
let files: FilesApi;
/** The administrator may read everything: the tests run as nobody then. */
const root = process.getuid?.() === 0;
beforeEach(async () => {
  if (root) process.seteuid?.(65534);
  dir = await mkdtemp(join(tmpdir(), "disk-files-"));
  await mkdir(join(dir, "closed"));
  await writeFile(join(dir, "closed/one.md"), "1");
  await writeFile(join(dir, "two.md"), "2");
  files = await openFiles({ backend: "node", root: dir }, {} as BackendContext);
});
afterEach(async () => {
  await chmod(join(dir, "closed"), 0o755);
  await rm(dir, { recursive: true });
  if (root) process.seteuid?.(0);
});
const list = async (path: string, recursive?: boolean) => {
  const paths: string[] = [];
  for await (const e of files.list(path, { recursive })) paths.push(e.path);
  return paths;
};

test.each([0o000, 0o444])("a folder that cannot be read (%o) is not an empty one", async (mode) => {
  expect(await list("/closed", true)).toEqual(["/closed/one.md"]);
  await chmod(join(dir, "closed"), mode);
  await expect(list("/closed", true)).rejects.toThrow("EACCES");
  // what goes past it goes on
  expect(await list("/closed")).toEqual([]);
  expect(await list("/", true)).toEqual(["/closed", "/two.md"]);
});

test("what is not there, or is no folder, still lists nothing", async () => {
  expect(await list("/none", true)).toEqual([]);
  expect(await list("/two.md", true)).toEqual([]);
});
