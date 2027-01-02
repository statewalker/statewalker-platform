// What the explorer shows of the files git knows changed (statewalker/statewalker-root#1075):
// through `system.files/info`, as each member may see it.

import {
  type FileAction,
  FileActionsFor,
  type FileInfoEntry,
  FilesInfo,
  WriteFile,
} from "@statewalker/system.files/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { expect, test, vi } from "vitest";
import { Commit, GetStatus, Init, Restore, type Status, Switch } from "../src/api.js";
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
      files
        .filter((f) => f.statuses.length)
        .map((f) => [f.uri.slice(at().length + 1), f.statuses.map((s) => [s.severity, s.word])]),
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
    args: { project: "p", panel: true },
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
  await ok(alice, Restore, { project: "p", paths: ["a.txt"], confirm: false });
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

test("a new folder is told of only to those who see a file in it", async () => {
  const dir = repository();
  put(dir, "docs/new/deep/secret.md", "secret\n");
  const { h, alice, bob, ok, statuses } = await opened(dir);
  await h.api("runtime", RT, "setRules", [
    { path: at("docs/new/deep/secret.md"), mode: "hidden", user: "bob" },
  ]);
  const paths = ["", "docs", "docs/new", "docs/new/deep"];
  expect(await statuses(alice, ...paths)).toMatchObject({ "docs/new": [["changed", "New"]] });
  expect(await statuses(bob, ...paths)).toEqual({});
  expect((await ok<Status>(bob, GetStatus, { project: "p" })).entries).toEqual([]);
  // one they see, beside it
  put(dir, "docs/new/deep/open.md", "open\n");
  expect(await statuses(bob, ...paths)).toMatchObject({ "docs/new": [["changed", "New"]] });
});

test("a repository that cannot be read takes nothing from the others", async () => {
  const dir = folder();
  for (const name of ["x", "y"]) {
    put(dir, `${name}/a.txt`, "one\n");
    git(`${dir}/${name}`, "init", "-q", "-b", "main");
    git(`${dir}/${name}`, "add", ".");
    git(`${dir}/${name}`, "commit", "-q", "-m", "first");
    put(dir, `${name}/a.txt`, "two\n");
  }
  put(dir, "y/.git/index", "not an index");
  const { alice, statuses } = await opened(dir);
  const failed = vi.spyOn(console, "error").mockImplementation(() => {});
  for (let i = 0; i < 3; i++)
    expect(await statuses(alice, "x/a.txt", "y/a.txt")).toEqual({
      "x/a.txt": [["changed", "Changed"]],
    });
  // read once, not on each question
  expect(failed.mock.calls.filter(([m]) => String(m).includes("could not be read"))).toHaveLength(
    1,
  );
  failed.mockRestore();
});

test("while files keep changing a repository is read one time after the other, git's commands between", async () => {
  const dir = repository();
  put(dir, "a.txt", "two\n");
  const { alice, ok, statuses } = await opened(dir);
  expect(await statuses(alice, "a.txt")).toEqual({ "a.txt": [["changed", "Changed"]] });
  // from now on a status takes 300 ms
  const { StatusCommand } = await import("@statewalker/vcs-commands");
  const call = StatusCommand.prototype.call;
  let reading = 0;
  const slow = vi.spyOn(StatusCommand.prototype, "call").mockImplementation(async function (
    this: InstanceType<typeof StatusCommand>,
  ) {
    reading++;
    await new Promise((done) => setTimeout(done, 300));
    return call.call(this);
  });
  const asked: Promise<object>[] = [];
  for (let i = 0; i < 20; i++) {
    await ok(alice, WriteFile, { uri: at(`docs/n${i}.md`), text: "n\n" });
    asked.push(statuses(alice, "a.txt"));
  }
  const started = Date.now();
  await ok(alice, GetStatus, { project: "p" });
  // its own reading, after the one under way and at most one more
  expect(Date.now() - started).toBeLessThan(2_000);
  // everybody was answered, with what was known
  for (const answer of await Promise.all(asked))
    expect(answer).toEqual({ "a.txt": [["changed", "Changed"]] });
  expect(reading).toBeLessThan(10);
  slow.mockRestore();
  // and the last change shows
  await vi.waitFor(
    async () => expect(await statuses(alice, "docs/n19.md")).toHaveProperty("docs/n19.md"),
    5_000,
  );
});

test("files whose names an address reads otherwise have their status", async () => {
  const dir = repository();
  put(dir, "a #1.txt", "new\n");
  put(dir, "docs/100%.md", "new\n");
  const { alice, statuses } = await opened(dir);
  expect(await statuses(alice, "a %231.txt", "docs/100%25.md", "docs")).toEqual({
    "a %231.txt": [["changed", "New"]],
    "docs/100%25.md": [["changed", "New"]],
    docs: [["changed", "1 changed"]],
  });
});

/** What is shown on the rows: the signs, the marks and the git menu's entries. */
async function shown(t: Awaited<ReturnType<typeof opened>>, token: string, ...paths: string[]) {
  const { files } = await t.ok<{ files: FileInfoEntry[] }>(token, FilesInfo, {
    uris: paths.map(at),
  });
  const of = (path: string) => files.find((f) => f.uri === at(path));
  return {
    signs: Object.fromEntries(
      paths.flatMap((p) => {
        const [status] = of(p)?.statuses ?? [];
        return status ? [[p, [status.sign, status.tone]]] : [];
      }),
    ),
    marks: (path: string) => of(path)?.marks ?? [],
  };
}
const menuOf = async (t: Awaited<ReturnType<typeof opened>>, token: string, ...paths: string[]) =>
  (
    await t.ok<{ actions: FileAction[] }>(token, FileActionsFor, { uris: paths.map(at) })
  ).actions.map((a) => a.command.split("/")[1]);

test("a file shows git's letter and colour, a folder the number of its changes, the rest is ignored", async () => {
  const dir = repository();
  put(dir, ".gitignore", "/out/\n*.log\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "ignore");
  put(dir, "a.txt", "two\n");
  put(dir, "docs/new.md", "new\n");
  put(dir, "docs/added.md", "added\n");
  git(dir, "add", "docs/added.md");
  put(dir, "out/deep/x.js", "x\n");
  put(dir, "docs/x.log", "x\n");
  const t = await opened(dir);
  const { signs } = await shown(
    t,
    t.alice,
    "",
    "a.txt",
    "docs",
    "docs/new.md",
    "docs/added.md",
    "docs/x.log",
    "docs/kept.md",
    "out",
    "out/deep/x.js",
  );
  expect(signs).toEqual({
    "": ["3", "modified"],
    "a.txt": ["M", "modified"],
    docs: ["2", "added"],
    "docs/new.md": ["U", "added"],
    "docs/added.md": ["A", "added"],
    "docs/x.log": [undefined, "ignored"],
    out: [undefined, "ignored"],
    "out/deep/x.js": [undefined, "ignored"],
  });
});

test("a repository's folder tells its branch and how it stands to its remote", async () => {
  const dir = repository();
  const t = await opened(dir);
  const mark = async () => (await shown(t, t.alice, "", "docs")).marks("")[0];
  const values = async () => (await mark())?.lines?.map((l) => l.value ?? "");
  /** The CLI wrote in `.git` alone: a file written here has it read again. */
  const again = () => t.ok(t.alice, WriteFile, { uri: at("docs/kept.md"), text: "kept\n" });
  expect((await mark())?.text).toBe("main");
  expect(await values()).toContain("No remote repository");
  expect((await shown(t, t.alice, "", "docs")).marks("docs")).toEqual([]);

  const remote = folder();
  git(remote, "init", "-q", "--bare", "-b", "main");
  git(dir, "remote", "add", "origin", remote);
  await again();
  await vi.waitFor(
    async () => expect(await values()).toContain("This branch is not published"),
    5_000,
  );
  expect((await mark())?.actions?.map((a) => a.title)).toEqual(["Open Git", "Publish branch"]);

  git(dir, "push", "-q", "-u", "origin", "main");
  await again();
  await vi.waitFor(
    async () =>
      expect(await mark()).toMatchObject({ text: "main ✓", ok: true, title: "Git: branch main" }),
    5_000,
  );
  expect(await values()).toContain("In step with origin/main");

  git(dir, "commit", "-q", "--allow-empty", "-m", "mine");
  await again();
  await vi.waitFor(async () => expect((await mark())?.text).toBe("main ↑1"), 5_000);
  expect((await mark())?.ok).toBeUndefined();
  // an agent, who does not see `.git`, is told nothing
  expect((await shown(t, t.agent, "")).marks("")).toEqual([]);
});

test("the settings take git's letters, colours and branch out of the lists, not out of a file's information", async () => {
  const dir = repository();
  put(dir, "a.txt", "two\n");
  const t = await opened(dir);
  const set = (what: string, value: boolean) =>
    t.ok(t.alice, SetSetting, { key: `org.statewalker.git/files-${what}`, value });
  const read = async () => {
    const { files } = await t.ok<{ files: FileInfoEntry[] }>(t.alice, FilesInfo, {
      uris: [at(), at("a.txt")],
    });
    const of = (uri: string) => files.find((f) => f.uri === uri);
    const [status] = of(at("a.txt"))?.statuses ?? [];
    return [status?.sign, status?.detail, status?.tone, of(at())?.marks?.[0]?.detail];
  };
  expect(await read()).toEqual(["M", undefined, "modified", undefined]);
  await set("changes", false);
  expect(await read()).toEqual(["M", true, "modified", undefined]);
  await set("colors", false);
  await set("branch", false);
  expect(await read()).toEqual(["M", true, undefined, true]);
  await set("changes", true);
  expect(await read()).toEqual(["M", undefined, undefined, true]);
});

test("the menu of a file offers what git can do with it, that of a folder in no repository to make one", async () => {
  const dir = repository();
  put(dir, "a.txt", "two\n");
  put(dir, "new.txt", "new\n");
  const t = await opened(dir);
  // (no comparison here: org.statewalker.compare is not in this application)
  expect(await menuOf(t, t.alice, "a.txt")).toEqual(["stage", "discard", "show", "show"]);
  expect(await menuOf(t, t.alice, "new.txt")).toEqual(["stage", "discard", "ignore", "show"]);
  expect(await menuOf(t, t.alice, "a.txt", "new.txt")).toEqual(["stage", "discard", "show"]);
  expect(await menuOf(t, t.alice, "docs/kept.md")).toEqual(["show", "show"]);
  git(dir, "add", "a.txt");
  await t.ok(t.alice, WriteFile, { uri: at("docs/kept.md"), text: "kept\n" });
  await vi.waitFor(
    async () => expect(await menuOf(t, t.alice, "a.txt")).toEqual(["unstage", "show", "show"]),
    5_000,
  );
  await t.h.api("runtime", RT, "setRules", [{ path: at(".git"), mode: "hidden", user: "bob" }]);
  expect(await menuOf(t, t.bob, "a.txt")).toEqual([]);

  const plain = folder();
  put(plain, "docs/x.md", "x\n");
  const none = await opened(plain);
  expect(await menuOf(none, none.alice, "docs")).toEqual(["init", "bundle-import"]);
  expect(await menuOf(none, none.alice, "docs/x.md")).toEqual([]);
});
