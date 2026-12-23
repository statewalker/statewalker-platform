// What the explorer shows of the files git knows changed (statewalker/statewalker-root#1075):
// through `system.files/info`, as each member may see it.

import { type FileInfoEntry, FilesInfo } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { Commit, Init, Restore, Switch } from "../src/api.js";
import { RT, start } from "./app.js";
import { folder, git, put } from "./cli.js";

const onDisk = (dir: string) => ({ name: "p", files: { backend: "node", root: dir } });
const at = (path = "") => `resource://p${path && `/${path}`}`;

function repository() {
  const dir = folder();
  git(dir, "init", "-q", "-b", "main");
  put(dir, "a.txt", "one\n");
  put(dir, "docs/readme.md", "# Readme\n");
  put(dir, "docs/kept.md", "kept\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "first");
  return dir;
}

async function opened(dir: string) {
  const t = await start([onDisk(dir)]);
  const statuses = async (token: string, ...paths: string[]) => {
    const { files } = await t.ok<{ files: FileInfoEntry[] }>(token, FilesInfo, {
      uris: paths.map(at),
    });
    return Object.fromEntries(
      files.map((f) => [f.uri.slice(at().length + 1), f.statuses.map((s) => [s.severity, s.word])]),
    );
  };
  return { ...t, statuses };
}

test("a changed and a new file have a status, a folder counts those inside, others none", async () => {
  const dir = repository();
  put(dir, "docs/readme.md", "# Changed\n");
  put(dir, "docs/deep/new.md", "new\n");
  const { alice, ok, statuses } = await opened(dir);
  expect(
    await statuses(
      alice,
      "",
      "a.txt",
      "docs",
      "docs/readme.md",
      "docs/deep/new.md",
      "docs/kept.md",
      "docs/deep",
    ),
  ).toEqual({
    "": [["changed", "2 changed"]],
    docs: [["changed", "2 changed"]],
    "docs/readme.md": [["changed", "Changed"]],
    // git tells of a new folder as one entry
    "docs/deep": [["changed", "New"]],
    "docs/deep/new.md": [["changed", "New"]],
  });
  const { files } = await ok<{ files: FileInfoEntry[] }>(alice, FilesInfo, { uris: [at("docs")] });
  expect(files[0]?.statuses[0]?.run).toEqual({
    title: "Show in Git",
    command: "org.statewalker.git/show",
    args: { project: "p" },
  });
});

test("a conflict weighs more than a change", async () => {
  const dir = repository();
  git(dir, "switch", "-q", "-c", "other");
  put(dir, "docs/readme.md", "# Theirs\n");
  git(dir, "commit", "-q", "-am", "theirs");
  git(dir, "switch", "-q", "main");
  put(dir, "docs/readme.md", "# Ours\n");
  git(dir, "commit", "-q", "-am", "ours");
  expect(() => git(dir, "merge", "-q", "other")).toThrow();
  put(dir, "docs/kept.md", "changed\n");
  const { alice, statuses } = await opened(dir);
  expect(await statuses(alice, "docs", "docs/readme.md")).toEqual({
    docs: [["conflict", "1 in conflict"]],
    "docs/readme.md": [["conflict", "Conflict"]],
  });
});

test("a commit, a restore and a switch are seen at once", async () => {
  const dir = repository();
  put(dir, "a.txt", "two\n");
  const { alice, ok, statuses } = await opened(dir);
  expect(await statuses(alice, "a.txt")).toEqual({ "a.txt": [["changed", "Changed"]] });
  await ok(alice, Commit, { project: "p", message: "second" });
  expect(await statuses(alice, "a.txt")).toEqual({});
  put(dir, "a.txt", "three\n");
  await ok(alice, Switch, { project: "p", name: "side", create: true });
  expect(await statuses(alice, "a.txt")).toEqual({ "a.txt": [["changed", "Changed"]] });
  await ok(alice, Restore, { project: "p", paths: ["a.txt"] });
  expect(await statuses(alice, "a.txt")).toEqual({});
});

test("a project that becomes a repository, and a repository inside another's folder", async () => {
  const dir = folder();
  put(dir, "site/index.md", "one\n");
  put(dir, "b.txt", "one\n");
  const { alice, ok, statuses } = await opened(dir);
  expect(await statuses(alice, "", "b.txt", "site/index.md")).toEqual({});
  await ok(alice, Init, { project: at("site") });
  expect(await statuses(alice, "", "b.txt", "site", "site/index.md")).toEqual({
    site: [["changed", "1 changed"]],
    "site/index.md": [["changed", "New"]],
  });
});

test("who may not read .git learns nothing, who does not see an entry is not told of it", async () => {
  const dir = repository();
  put(dir, "docs/readme.md", "# Changed\n");
  put(dir, "docs/secret.md", "secret\n");
  const { h, alice, bob, agent, statuses } = await opened(dir);
  // an agent does not see `.git` by the fragment's own rule
  expect(await statuses(agent, "docs", "docs/readme.md")).toEqual({});
  await h.api("runtime", RT, "setRules", [
    { path: at("docs/secret.md"), mode: "hidden", user: "bob" },
  ]);
  expect(await statuses(alice, "docs")).toEqual({ docs: [["changed", "2 changed"]] });
  expect(await statuses(bob, "docs")).toEqual({ docs: [["changed", "1 changed"]] });
});
