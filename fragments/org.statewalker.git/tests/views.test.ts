// The history view on the test application (statewalker/statewalker-root#858): one per member and
// project, `params.user` its audience; its data read as that member (their path rules), and its
// actions run as the member whose connection acts.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { expect, test } from "vitest";
import { historyView, ShowHistory, type Status } from "../src/api.js";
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
  expect(model.branches).toEqual({ current: "main", branches: ["main"] });
  // alice's connection is not served bob's view
  expect(aliceTab.model(surfaceId)).toBeUndefined();

  // alice's own view sees what she may: the secret folder too
  const mine = await ok<{ surfaceId: string }>(alice, ShowHistory, { project: "p" });
  await aliceTab.until(() => filled(aliceTab.model(mine.surfaceId)));
  expect(
    ((aliceTab.model(mine.surfaceId) as Json).status as Status).entries.map((e) => e.path),
  ).toEqual(["a.txt", "secret/"]);

  // bob selects a.txt: its diff; bob's commit is refused (the project hides a path from him)
  await bobTab.act(surfaceId, "select", { path: "a.txt" });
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
