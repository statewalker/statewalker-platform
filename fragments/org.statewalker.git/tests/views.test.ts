// The history view on the test application (statewalker/statewalker-root#858): one per member and
// project, `params.user` its audience; its data read as that member (their path rules), and its
// actions run as the member whose connection acts.

import { readFileSync } from "node:fs";
import { Subscriber } from "@statewalker/core.host/testing";
import { command, defineFragment } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import { dialogsView, Workbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { Commit, historyView, ShowHistory, type Status } from "../src/api.js";
import { RT, start } from "./app.js";
import { folder, git, put } from "./cli.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
type Json = any;

function project() {
  const dir = folder();
  git(dir, "init", "-q", "-b", "main");
  put(dir, "a.txt", "one\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "first");
  put(dir, "a.txt", "one\ntwo\n");
  put(dir, "secret/key.txt", "k\n");
  return dir;
}

/** A model filled: its fields come frame by frame. */
const filled = (m: Json) => !!(m?.status && m.commits && m.branches && m.remotes && m.checkpoints);

const onDisk = (dir: string) => ({ name: "p", files: { backend: "node", root: dir } });

test("a member's view: theirs alone, filled as them, its actions run as them", async () => {
  const dir = project();
  const { h, alice, bob, ok } = await start([onDisk(dir)]);
  await h.api("runtime", RT, "setRules", [
    { path: "resource://p/secret", mode: "hidden", user: "bob" },
  ]);
  const aliceTab = new Subscriber("alice", await h.connectWith(alice, RT));
  const bobTab = new Subscriber("bob", await h.connectWith(bob, RT));

  const { surfaceId } = await ok<{ surfaceId: string }>(bob, ShowHistory, { project: "p" });
  expect(surfaceId).toBe(historyView("bob", "p"));
  await bobTab.until(() => filled(bobTab.model(surfaceId)));
  const model = bobTab.model(surfaceId) as Json;
  expect(model.labels["changes.commit"]).toBe("Commit");
  expect((model.status as Status).entries.map((e) => e.path)).toEqual(["a.txt"]);
  expect(model.commits.map((c: Json) => c.message.trim())).toEqual(["first"]);
  expect(model.branches).toMatchObject({ current: "main", branches: ["main"] });
  // alice's connection is not served bob's view
  expect(aliceTab.model(surfaceId)).toBeUndefined();

  // alice's own view sees what she may: the secret folder too
  const mine = await ok<{ surfaceId: string }>(alice, ShowHistory, { project: "p" });
  await aliceTab.until(() => filled(aliceTab.model(mine.surfaceId)));
  expect(
    ((aliceTab.model(mine.surfaceId) as Json).status as Status).entries.map((e) => e.path),
  ).toEqual(["a.txt", "secret/"]);

  // bob selects a.txt: its diff; bob's commit is refused (the project hides a path from him)
  await bobTab.act(surfaceId, "show", { show: { selected: "a.txt" } });
  await bobTab.until(() => (bobTab.model(surfaceId) as Json)?.diff?.includes("+two"));
  await bobTab.act(surfaceId, "commit", { message: "by bob" });
  await bobTab.until(() => /may not change/.test((bobTab.model(surfaceId) as Json)?.error ?? ""));

  // alice commits from her view; the CLI sees it
  await aliceTab.act(mine.surfaceId, "commit", { message: "by alice" });
  await aliceTab.until(() => (aliceTab.model(mine.surfaceId) as Json)?.commits?.length === 2);
  expect(git(dir, "log", "-1", "--format=%s %an").trim()).toBe("by alice alice");
});

test("a project with no repository: the view offers to make one, and checkpoints", async () => {
  const { h, alice, ok } = await start(["p"]);
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, ShowHistory, {});
  await tab.until(() => (tab.model(surfaceId) as Json)?.repository === false);
  await tab.act(surfaceId, "checkpoint");
  await tab.until(() => (tab.model(surfaceId) as Json)?.checkpoints?.length === 1);
  await tab.act(surfaceId, "init");
  await tab.until(() => (tab.model(surfaceId) as Json)?.repository === true);
  expect((tab.model(surfaceId) as Json).status.clean).toBe(true);
});

const TESTS = "test.works";
const WorkOn = declare(TESTS).command("work-on", {
  title: "Work on",
  input: s.object({ uri: s.string(), user: s.string() }),
  output: s.object({}),
});
/** Stands in for a file brought to the front. */
const works = defineFragment({
  id: TESTS,
  title: "Works",
  contributes: [
    command(WorkOn, async (ctx, { uri, user }) => {
      ctx.get(Workbench).workOn(uri, user);
      return {};
    }),
  ],
});

test("a view opened for no project follows the one its member works in", async () => {
  const { h, alice, ok } = await start([onDisk(project()), "q"], [works]);
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const own = await ok<{ surfaceId: string }>(alice, ShowHistory, { project: "p" });
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, ShowHistory, {});
  expect(surfaceId).toBe(historyView("alice", ""));
  const m = (id = surfaceId) => tab.model(id) as Json;
  await tab.until(() => m()?.project === "p" && m().follows && filled(m(own.surfaceId)));

  await ok(alice, WorkOn, { uri: "resource://q", user: "alice" });
  await tab.until(() => m().current === "resource://q");
  await tab.act(surfaceId, "follow"); // what its panel does
  await tab.until(() => m().project === "q" && m().repository === false);
  // the one opened for a project stays there
  await tab.act(own.surfaceId, "follow");
  expect(m(own.surfaceId).project).toBe("p");

  await tab.act(surfaceId, "pin", { on: true });
  await ok(alice, WorkOn, { uri: "resource://p", user: "alice" });
  await tab.act(surfaceId, "follow");
  expect(m().project).toBe("q");
  await tab.act(surfaceId, "pin", { on: false });
  await tab.until(() => m().project === "p" && m().repository === true);
  // a message written for the project shown is committed there, whatever the view follows since
  await tab.act(surfaceId, "commit", { project: "p", message: "mine" });
  await tab.until(() => m().commits?.length === 2);
});

test("a project's folder in a repository's storage shows that repository", async () => {
  const dir = project();
  put(dir, "site/.project/manifest.json", JSON.stringify({ name: "site" }));
  const { h, alice, ok } = await start([onDisk(dir)], [works]);
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  await ok(alice, WorkOn, { uri: "resource://p/site", user: "alice" });
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, ShowHistory, {});
  await tab.until(() => (tab.model(surfaceId) as Json)?.repository === true);
  expect((tab.model(surfaceId) as Json).project).toBe("p");
  // chosen here, the folder itself is shown, and stays (to make a repository of it)
  await tab.act(surfaceId, "project", { name: "resource://p/site" });
  await tab.act(surfaceId, "follow"); // what its panel does
  expect((tab.model(surfaceId) as Json).project).toBe("resource://p/site");
  await ok(alice, ShowHistory, {}); // View › Git again
  await tab.act(surfaceId, "refresh");
  expect((tab.model(surfaceId) as Json).project).toBe("resource://p/site");
});

test("a refused switch stays said when the view reads the project again by itself", async () => {
  const dir = project();
  git(dir, "switch", "-q", "-c", "side");
  put(dir, "a.txt", "theirs\n");
  git(dir, "commit", "-q", "-am", "side");
  git(dir, "switch", "-q", "-");
  put(dir, "a.txt", "mine\n");
  const { h, alice, ok } = await start([onDisk(dir)]);
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, ShowHistory, { project: "p" });
  const m = () => tab.model(surfaceId) as Json;
  await tab.until(() => filled(m()));
  await tab.act(surfaceId, "switch", { name: "side" });
  await tab.until(() => m().error);
  expect(m().error).toMatch(/a\.txt/);
  await tab.act(surfaceId, "refresh", { auto: true });
  expect(m().error).toMatch(/a\.txt/);
  await tab.act(surfaceId, "refresh");
  expect(m().error).toBe("");
});

test("a storage whose name has a percent sign is shown by its name", async () => {
  const { h, alice, ok } = await start([{ ...onDisk(project()), name: "a/50% off" }]);
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, ShowHistory, {
    project: "a/50% off",
  });
  await tab.until(() => String((tab.model(surfaceId) as Json)?.title).endsWith(": 50% off"));
});

test("changes are staged and committed from the view, a commit's files and a file's history shown", async () => {
  const dir = project();
  const { h, alice, ok } = await start([onDisk(dir)]);
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, ShowHistory, { project: "p" });
  const m = () => tab.model(surfaceId) as Json;
  await tab.until(() => filled(m()));
  await tab.act(surfaceId, "stage", { paths: ["a.txt"] });
  await tab.until(() => m().status.entries.some((e: Json) => e.staged === "M"));
  await tab.act(surfaceId, "commit", { message: "second", staged: true });
  await tab.until(() => m().commits.length === 2);
  expect(git(dir, "status", "--short").trim()).toBe("?? secret/");

  // a new folder is one entry, and lists what a commit would take of it
  await tab.act(surfaceId, "show", { show: { selected: "secret/" } });
  await tab.until(() => m().inside);
  expect(m().inside.files.every((path: string) => path.startsWith("secret/"))).toBe(true);
  expect(m().inside.files.length).toBeGreaterThan(0);

  await tab.act(surfaceId, "show", { show: { commit: m().commits[0].id } });
  await tab.until(() => m().files?.length === 1);
  expect(m().files).toEqual([{ path: "a.txt", change: "M" }]);

  await tab.act(surfaceId, "commit", { message: "third" });
  await tab.until(() => m().commits.length === 3);
  await ok(alice, ShowHistory, { project: "p", path: "a.txt" });
  await tab.until(() => m().path === "a.txt");
  expect(m().commits.map((c: Json) => c.message.trim())).toEqual(["second", "first"]);
  // told again, it stays on what it shows
  await ok(alice, ShowHistory, { project: "p" });
  expect(m().path).toBe("a.txt");
});

test("a version is opened as a folder from the history, and closed there", async () => {
  const dir = project();
  const { h, alice, ok } = await start([onDisk(dir)]);
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, ShowHistory, { project: "p" });
  const m = () => tab.model(surfaceId) as Json;
  await tab.until(() => filled(m()));
  expect(m().versions).toEqual([]);
  const { id } = m().commits[0];
  await tab.act(surfaceId, "openVersion", { version: id });
  await tab.until(() => m().versions.length === 1);
  const [version] = m().versions;
  expect(version).toMatchObject({ id, name: `p-${id.slice(0, 7)}` });
  expect(git(dir, "status", "--short")).not.toContain(version.name);
  await tab.act(surfaceId, "closeVersion", { uri: version.uri });
  await tab.until(() => m().versions.length === 0);
  expect(m().error).toBeFalsy();
});

test("what is lost is asked for first, a branch with commits of its own too", async () => {
  const dir = project();
  const { h, alice, ok } = await start([onDisk(dir)]);
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, ShowHistory, { project: "p" });
  const m = () => tab.model(surfaceId) as Json;
  await tab.until(() => filled(m()));
  /** Answers the dialog that opens. */
  const answers = async (title: string, choice: string) => {
    const dialog = () => (tab.model(dialogsView("alice")) as Json)?.dialog;
    await tab.until(() => dialog()?.title === title);
    await tab.act(dialogsView("alice"), "answer", { id: dialog().id, choice });
    await tab.until(() => dialog()?.title !== title);
  };
  const kept = tab.act(surfaceId, "discard", { paths: ["a.txt"] });
  await answers("Discard the changes in a.txt?", "cancel");
  await kept;
  expect(git(dir, "status", "--short")).toContain(" M a.txt");
  const gone = tab.act(surfaceId, "discard", { paths: ["a.txt"] });
  await answers("Discard the changes in a.txt?", "yes");
  await gone;
  await tab.until(() => !m().status.entries.some((e: Json) => e.path === "a.txt"));

  // one side of a conflict, whole, is asked for too: what was edited in the file goes
  git(dir, "switch", "-q", "-c", "theirs");
  put(dir, "a.txt", "theirs\n");
  git(dir, "commit", "-q", "-am", "theirs");
  git(dir, "switch", "-q", "main");
  put(dir, "a.txt", "ours\n");
  git(dir, "commit", "-q", "-am", "ours");
  await tab.act(surfaceId, "merge", { name: "theirs" });
  put(dir, "a.txt", "half resolved\n");
  const undecided = tab.act(surfaceId, "resolve", { paths: ["a.txt"], side: "ours" });
  await answers("Keep one side of a.txt?", "cancel");
  await undecided;
  expect(readFileSync(`${dir}/a.txt`, "utf8")).toBe("half resolved\n");
  const decided = tab.act(surfaceId, "resolve", { paths: ["a.txt"], side: "ours" });
  await answers("Keep one side of a.txt?", "yes");
  await decided;
  expect(readFileSync(`${dir}/a.txt`, "utf8")).toBe("ours\n");
  await tab.act(surfaceId, "commit", { message: "merged", staged: true });
  git(dir, "branch", "-q", "-D", "theirs");

  git(dir, "switch", "-q", "-c", "side");
  git(dir, "commit", "-q", "--allow-empty", "-m", "side");
  git(dir, "switch", "-q", "main");
  const deleted = tab.act(surfaceId, "deleteBranch", { name: "side" });
  await answers("Delete the branch side?", "yes");
  await answers("Delete side with its own commits?", "yes");
  await deleted;
  await tab.until(() => m().branches.branches.length === 1);
  expect(git(dir, "branch", "--list").trim()).toBe("* main");
});

test("what git does elsewhere has the view read again", async () => {
  const { h, alice, ok } = await start([onDisk(project())]);
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, ShowHistory, { project: "p" });
  const m = () => tab.model(surfaceId) as Json;
  await tab.until(() => filled(m()));
  const before = m().stale ?? 0;
  await ok(alice, Commit, { project: "p", message: "elsewhere" });
  await tab.until(() => m().stale > before);
});

test("a repository in a folder that is no project is shown in the panel that follows its member", async () => {
  const dir = folder();
  put(dir, "readme.md", "one\n");
  put(dir, "site/a.txt", "one\n");
  git(`${dir}/site`, "init", "-q", "-b", "main");
  git(`${dir}/site`, "add", ".");
  git(`${dir}/site`, "commit", "-q", "-m", "first");
  const { h, alice, ok } = await start([onDisk(dir)]);
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, ShowHistory, {});
  const m = () => tab.model(surfaceId) as Json;
  await tab.until(() => m()?.repository === false);
  const site = "resource://p/site";
  // as the mark on its folder does
  const shown = await ok<{ surfaceId: string }>(alice, ShowHistory, { project: site, panel: true });
  expect(shown.surfaceId).toBe(surfaceId);
  await tab.until(() => m().project === site && m().repository === true);
  await tab.act(surfaceId, "follow");
  expect(m().project).toBe(site);
});
