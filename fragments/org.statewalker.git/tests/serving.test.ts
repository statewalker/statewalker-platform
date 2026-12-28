// A repository served to a peer (`GitServer`, statewalker/statewalker-root#861), whose requests and
// answers go between the halves in parts. org.statewalker.file-sync's tests serve whole shares.

import { randomBytes } from "node:crypto";
import { Git } from "@statewalker/vcs-commands";
import { createDefaultTransports } from "@statewalker/vcs-transport";
import { createHttpeersConnector } from "@statewalker/vcs-transport-httpeers";
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import { PART } from "../src/halves.js";
import { type Lending, perform } from "../src/repositories.js";
import { projectOn } from "./joined.js";

const enc = new TextEncoder();
async function read(files: FilesApi, path: string) {
  const parts: Uint8Array[] = [];
  for await (const part of files.read(path)) parts.push(part);
  return Buffer.concat(parts);
}

/** A project served, and a peer's repository whose remote `origin` it is. */
async function served(refuses: Lending["refuses"]) {
  const files = new MemFilesApi();
  const { project, changed } = projectOn(files);
  await perform(project, "init", {});
  /** The bytes of each request and answer. */
  const sizes = { sent: 0, got: 0, part: 0 };
  const fetchImpl = async (request: Request) => {
    const url = new URL(request.url);
    const body = new Uint8Array(await request.arrayBuffer());
    const service = url.searchParams.get("service");
    const path = url.pathname.replace("/peer/repo", "");
    const parts: Uint8Array<ArrayBuffer>[] = [];
    const take = (part: Uint8Array) => {
      parts.push(new Uint8Array(part));
      sizes.part = Math.max(sizes.part, part.length);
    };
    const { status, headers } = await perform(
      project,
      "exchange",
      {
        method: request.method,
        path,
        ...(service ? { service } : {}),
        headers: Object.fromEntries(request.headers),
        size: body.length,
        receives: `${service}${path}`.includes("git-receive-pack"),
      },
      { body, take, ...(refuses ? { refuses } : {}) },
    );
    const answer = new Blob(parts);
    sizes.sent = Math.max(sizes.sent, body.length);
    sizes.got = Math.max(sizes.got, answer.size);
    return new Response(answer, { status, headers });
  };
  const transports = createDefaultTransports();
  transports.register(
    createHttpeersConnector({ fetchImpl, peerUrl: (peer: string) => `http://mesh.test/${peer}` }),
  );
  const theirs = new MemFilesApi();
  const made = await Git.init()
    .setFilesApi(theirs)
    .setWorktree(true)
    .setInitialBranch("main")
    .call();
  const git = Git.fromWorkingCopy(made.git.workingCopy, { transports });
  await git.remoteAdd().setName("origin").setUri("httpeers://peer/repo").call();
  const commit = async (path: string, bytes: Uint8Array) => {
    await theirs.write(path, [bytes]);
    await git.add().addFilepattern(".").call();
    await git.commit().setMessage(path).setAuthor("bob", "bob@x").call();
  };
  const push = async () => {
    const { remoteUpdates } = await git
      .push()
      .setRemote("origin")
      .setRefSpecs("refs/heads/main:refs/heads/main")
      .call();
    return remoteUpdates.map((u) => String(u.status));
  };
  return { files, theirs, git, commit, push, changed, sizes };
}

test("a push and a pull larger than one part arrive whole", async () => {
  const { files, theirs, git, commit, push, changed, sizes } = await served(() => false);
  const large = randomBytes(PART + 1000);
  await commit("/large.bin", large);
  await push();
  expect((await read(files, "/large.bin")).equals(large)).toBe(true);
  expect(changed).toEqual(["resource://p/large.bin"]);
  expect(sizes.sent).toBeGreaterThan(PART);

  // the folder's changes are committed before a pull
  const other = randomBytes(PART + 2000);
  await files.write("/other.bin", [other]);
  await git.pull().setRemote("origin").setRemoteBranchName("main").setRebase(false).call();
  expect((await read(theirs, "/other.bin")).equals(other)).toBe(true);
  expect(sizes.got).toBeGreaterThan(PART);
  expect(sizes.part).toBe(PART);
});

test("a pushed path the caller may not write rejects the push; so does no rule at all", async () => {
  for (const refuses of [(path: string) => path === "locked.md", undefined]) {
    const { files, commit, push, changed } = await served(refuses);
    await commit("/locked.md", enc.encode("mine"));
    expect(await push()).not.toContain("OK");
    expect(await files.exists("/locked.md")).toBe(false);
    expect(await files.exists("/.git/refs/heads/main")).toBe(false);
    expect(changed).toEqual([]);
  }
});

test("a file saved while a push arrives is kept, and the push refused", async () => {
  const late: { save?: () => Promise<void> } = {};
  const { files, commit, push } = await served(() => false);
  await commit("/a.md", enc.encode("theirs"));
  // saved between the commit of the folder and the update of its branch: as the pack is written
  const { write } = files;
  late.save = () => write.call(files, "/a.md", [enc.encode("mine")]);
  files.write = async (path, content) => {
    await write.call(files, path, content);
    if (path.includes("/objects/") && late.save) {
      const { save } = late;
      late.save = undefined;
      await save();
    }
  };
  expect(await push()).not.toContain("OK");
  expect((await read(files, "/a.md")).toString()).toBe("mine");
});
