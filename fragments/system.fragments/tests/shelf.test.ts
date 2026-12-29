// Repositories of fragments as the server part reads them, against the git CLI's own: a server's,
// a folder's repositories (bare or not) and bundles, an index; and a release written to a folder,
// which the git CLI reads.

import { join } from "node:path";
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { NodeFilesApi } from "@statewalker/webrun-files-node";
import { afterAll, beforeAll, expect, test } from "vitest";
import { releaseOf } from "../src/names.js";
import { folderShelf, forget, releaseFile, remoteShelf } from "../src/shelf.js";
import { folder, git, put } from "./cli.js";
import { serveGit } from "./http-backend.js";

const A = "org.example.a";
let root = "";
let server: Awaited<ReturnType<typeof serveGit>>;

/** A repository of `id`'s releases at `<root>/<name>`, each a commit with its tag. */
function repository(name: string, id: string, versions: string[], { light = false } = {}) {
  const dir = join(root, name);
  git(root, "init", "-q", "-b", "main", name);
  for (const version of versions) {
    put(dir, "fragment.json", JSON.stringify({ id, version }));
    put(dir, "runtime.js", `export default "${id} ${version}";`);
    git(dir, "add", ".");
    git(dir, "commit", "-qm", version);
    git(dir, "tag", ...(light ? [] : ["-a", "-m", version]), `${id}@${version}`);
  }
  git(dir, "tag", "unrelated");
  return dir;
}
const names = (shelf: { releases: { id: string; version: string; at?: string }[] }) =>
  shelf.releases.map((r) => `${r.at ?? ""}:${r.id}@${r.version}`).sort();

beforeAll(async () => {
  root = folder("fragments-");
  const a = repository("a", A, ["1.0.0", "1.1.0"]);
  repository("b", "org.example.b", ["2.0.0"], { light: true });
  git(root, "clone", "-q", "--bare", "b", "bare.git");
  git(a, "bundle", "create", "-q", join(root, "a.bundle"), "--all");
  git(a, "bundle", "create", "-q", join(root, "part.bundle"), `${A}@1.0.0..${A}@1.1.0`);
  put(root, "index/index.json", "{}");
  git(join(root, "index"), "init", "-q", "-b", "main");
  put(
    root,
    "index/index.json",
    JSON.stringify({
      fragments: [
        { id: A, repository: "https://example.org/a.git", title: "A", mood: 1 },
        { id: "org.example.local", repository: "file:///etc" },
      ],
    }),
  );
  git(join(root, "index"), "add", ".");
  git(join(root, "index"), "commit", "-qm", "index");
  server = await serveGit(root);
});
afterAll(() => server.close());

test("a tag names a release by its fragment and version", () => {
  expect(releaseOf("org.example.a@1.0.0-beta.1")).toEqual({ id: A, version: "1.0.0-beta.1" });
  for (const tag of ["v1.0.0", "org.example.a@v1.0.0", "org.example.a@next", "@scope/x@1.0.0"])
    expect(releaseOf(tag)).toBeUndefined();
});

test("a repository at a URL lists its tags, and a release is read by its commit", async () => {
  const storage = new MemFilesApi();
  const url = server.url("a/.git");
  const shelf = await remoteShelf(storage, url);
  expect(names(shelf)).toEqual([`:${A}@1.0.0`, `:${A}@1.1.0`]);
  for (const release of shelf.releases)
    expect(await releaseFile(storage, url, undefined, release, "runtime.js")).toBe(
      `export default "${A} ${release.version}";`,
    );
  const [release] = shelf.releases;
  if (!release) throw new Error("no release");
  await expect(releaseFile(storage, url, undefined, release, "server.js")).rejects.toThrow(
    /has no server.js/,
  );
  // a commit that the tag no longer names is not taken from it
  const moved = { ...release, commit: "0".repeat(40) };
  await expect(releaseFile(storage, url, undefined, moved, "runtime.js")).rejects.toThrow();
  await forget(storage, url);
  expect(await Array.fromAsync(storage.list("/"))).toEqual([]);
});

test("an index names the repositories of fragments, at URLs alone", async () => {
  const shelf = await remoteShelf(new MemFilesApi(), server.url("index/.git"));
  expect(shelf).toEqual({
    releases: [],
    builds: [],
    problems: [],
    index: [{ id: A, repository: "https://example.org/a.git", title: "A" }],
  });
});

test("a folder holds repositories and bundles, and what cannot be read is told", async () => {
  const storage = new MemFilesApi();
  const files: FilesApi = new NodeFilesApi({ rootDir: root });
  const uri = "resource://shelf";
  const shelf = await folderShelf(storage, uri, files);
  expect(names(shelf)).toEqual([`a:${A}@1.0.0`, `a:${A}@1.1.0`, "b:org.example.b@2.0.0"]);
  expect(shelf.problems).toEqual([
    { at: "part.bundle", message: expect.stringMatching(/lacks the history/) },
  ]);
  for (const release of shelf.releases)
    expect(await releaseFile(storage, uri, files, release, "runtime.js")).toBe(
      `export default "${release.id} ${release.version}";`,
    );
});

test("a repository itself, bare or not, or a bundle alone", async () => {
  const at = async (dir: string) =>
    names(await folderShelf(new MemFilesApi(), "resource://x", new NodeFilesApi({ rootDir: dir })));
  expect(await at(join(root, "b"))).toEqual([":org.example.b@2.0.0"]);
  expect(await at(join(root, "bare.git"))).toEqual([":org.example.b@2.0.0"]);

  const dir = folder("bundles-");
  const files = new NodeFilesApi({ rootDir: dir });
  const storage = new MemFilesApi();
  git(join(root, "a"), "bundle", "create", "-q", join(dir, "a.bundle"), `${A}@1.0.0`);
  const shelf = () => folderShelf(storage, "resource://x", files);
  expect(names(await shelf())).toEqual([`a.bundle:${A}@1.0.0`]);
  // the file replaced: its releases are the new one's
  git(join(root, "a"), "bundle", "create", "-q", join(dir, "a.bundle"), "--tags");
  const { releases } = await shelf();
  expect(releases).toHaveLength(2);
  const [last] = releases.slice(-1);
  if (!last) throw new Error("no release");
  expect(await releaseFile(storage, "resource://x", files, last, "fragment.json")).toContain(A);
});
