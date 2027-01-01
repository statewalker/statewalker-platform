// A repository in a folder of the person's computer, which their page keeps: Chrome lets no page
// write in its `.git`, and making one tells so, in words the person can act on.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { servePageFiles } from "@statewalker/core.host/page";
import { StorageError } from "@statewalker/core.sdk";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import { Init } from "../src/api.js";
import { RT, start } from "./app.js";

/** The page's folder, whose `.git` refuses every write as `DirectoryFiles` does. */
class Picked extends MemFilesApi {
  #check(path: string) {
    if (/(^|\/)\.git(\/|$)/.test(path)) throw new StorageError("protected", "Not in a .git folder");
  }
  override async mkdir(path: string) {
    this.#check(path);
    return super.mkdir(path);
  }
  override async write(...args: Parameters<MemFilesApi["write"]>) {
    this.#check(args[0]);
    return super.write(...args);
  }
}

test("git init in a picked folder: the browser's refusal is told, and nothing is left", async () => {
  const app = await start([{ name: "sandbox", files: { backend: "page-local", handle: "h1" } }]);
  const folder = new Picked();
  await folder.write("/notes/a.md", [new TextEncoder().encode("one")]);
  servePageFiles(app.h.connect(RT, "storage") as never, async () => folder);
  const reply = await app.run(app.alice, Init, { project: "resource://sandbox/notes" });
  expect(reply).toMatchObject({ status: 422, code: "storage-refused" });
  expect(reply.error).toContain("does not let a page write in a .git folder");
  expect(reply.error).toContain("synchronize this folder");
  expect(await folder.exists("/notes/.git")).toBe(false);
}, 60_000);

test("git init that the host's file system refuses keeps the host's paths to itself", async () => {
  const dir = mkdtempSync(join(tmpdir(), "git-refused-"));
  writeFileSync(join(dir, ".git"), "not a folder");
  const app = await start([{ name: "p", files: { backend: "node", root: dir } }]);
  const reply = await app.run(app.bob, Init, { project: "p" });
  expect(reply).toMatchObject({ status: 422, code: "refused" });
  expect(JSON.stringify(reply)).not.toContain(dir);
}, 60_000);

test("git init that git refuses tells git's reason", async () => {
  const app = await start(["p"]);
  const reply = await app.run(app.alice, Init, { project: "p", branch: "no good" });
  expect(reply).toMatchObject({ status: 422, code: "refused" });
  expect(reply.error).toContain("no good");
}, 60_000);
