// The git fragment on statewalker-root#857's projects (statewalker/statewalker-root#858): a
// project is a folder (with `.project/manifest.json`) inside a mount, its `.git` at the folder,
// named by its URI; a folder holding `.git` has the git nature; the history view of a project is
// marked stale by the change stream when its files change, so its panel reads it again.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Subscriber } from "@statewalker/core.host/testing";
import { expect, test } from "vitest";
import {
  Commit,
  type CommitInfo,
  GetStatus,
  Ignore,
  ListCheckpoints,
  Log,
  RestoreCheckpoint,
  ShowHistory,
  type Status,
  TakeCheckpoint,
} from "../src/api.js";
import { RT, start } from "./app.js";
import { folder, git, put } from "./cli.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model and the files commands' answers
type Json = any;

const SITE = "resource://w/apps/site";

/** A mount `w` holding a project folder apps/site (its manifest, its own `.git` by the CLI) and
 * files outside it. */
function workspace() {
  const dir = folder();
  put(dir, "outside.txt", "not the site's\n");
  const site = join(dir, "apps", "site");
  put(site, ".project/manifest.json", JSON.stringify({ name: "site" }));
  put(site, "index.html", "<h1>v1</h1>\n");
  git(site, "init", "-q", "-b", "main");
  git(site, "add", ".");
  git(site, "commit", "-q", "-m", "first");
  put(site, "index.html", "<h1>v2</h1>\n");
  return { dir, site };
}

const onDisk = (dir: string) => ({ name: "w", files: { backend: "node", root: dir } });

test("a project folder inside a mount, named by its URI: its own .git, its own files", async () => {
  const { dir, site } = workspace();
  const { alice, ok, run } = await start([onDisk(dir)]);
  const status = await ok<Status>(alice, GetStatus, { project: SITE });
  expect(status.entries).toEqual([{ path: "index.html", state: "modified", unstaged: "M" }]);
  const { id } = await ok<{ id: string }>(alice, Commit, { project: SITE, message: "v2" });
  expect(git(site, "rev-parse", "HEAD").trim()).toBe(id);
  expect(git(site, "status", "--porcelain")).toBe("");
  const { commits } = await ok<{ commits: CommitInfo[] }>(alice, Log, { project: SITE });
  expect(commits.map((c) => c.message.trim())).toEqual(["v2", "first"]);
  expect((await ok<Status>(alice, GetStatus, { project: SITE })).clean).toBe(true);
  // the mount itself is no repository
  expect((await run(alice, GetStatus, { project: "w" })).error).toMatch(/not a repository/);

  // a checkpoint of the folder holds the folder only
  const cp = await ok<{ id: string }>(alice, TakeCheckpoint, { project: SITE });
  put(site, "index.html", "ruined\n");
  put(dir, "outside.txt", "changed too\n");
  await ok(alice, RestoreCheckpoint, { project: SITE, id: cp.id });
  expect(readFileSync(join(site, "index.html"), "utf8")).toBe("<h1>v2</h1>\n");
  expect(readFileSync(join(dir, "outside.txt"), "utf8")).toBe("changed too\n");
});

test("a project folder by its own name, as the builds take it: read, committed, ignored", async () => {
  const { dir, site } = workspace();
  const { alice, ok, run } = await start([onDisk(dir)]);
  const status = await ok<Status>(alice, GetStatus, { project: "site" });
  expect(status.entries.map((e) => e.path)).toEqual(["index.html"]);
  await ok(alice, Ignore, { project: "site", paths: ["build"] });
  const { id } = await ok<{ id: string }>(alice, Commit, { project: "site", message: "v2" });
  expect(git(site, "rev-parse", "HEAD").trim()).toBe(id);
  await ok(alice, TakeCheckpoint, { project: "site" });
  expect((await ok<Json>(alice, ListCheckpoints, { project: "site" })).checkpoints).toHaveLength(1);
  expect((await ok<Json>(alice, ShowHistory, { project: "site" })).surfaceId).toBeTruthy();
  // a name that two projects have is not guessed; each is still named by its URI
  put(join(dir, "other"), ".project/manifest.json", JSON.stringify({ name: "site" }));
  await ok(alice, { id: "system.files/write" }, { uri: "resource://w/other/a.txt", text: "a" });
  expect((await run(alice, GetStatus, { project: "site" })).error).toBe('No project "site"');
  expect((await ok<Status>(alice, GetStatus, { project: SITE })).clean).toBe(true);
});

test("a folder holding .git has the git nature", async () => {
  const { dir } = workspace();
  const { alice, ok } = await start([onDisk(dir)]);
  const natures = await ok<Json>(alice, { id: "system.files/natures" }, { uri: SITE });
  expect(natures.natures.map((n: { id: string }) => n.id)).toContain("org.statewalker.git");
  expect(natures.detected).toContain("org.statewalker.git");
  const { projects } = await ok<Json>(alice, { id: "system.files/projects" }, {});
  const site = projects.find((p: { uri: string }) => p.uri === SITE);
  expect(site?.natures).toContain("org.statewalker.git");
});

test("the history view lists the project folders, and goes stale when its project's files change", async () => {
  const { dir } = workspace();
  const { h, alice, ok } = await start([onDisk(dir)]);
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, ShowHistory, { project: SITE });
  await tab.until(() => (tab.model(surfaceId) as Json)?.projects?.length);
  expect((tab.model(surfaceId) as Json).projects).toEqual(["w", SITE]);
  expect((tab.model(surfaceId) as Json).stale).toBeFalsy();
  // a change outside the project leaves the view as it is; one inside marks it stale
  await ok(alice, { id: "system.files/write" }, { uri: "resource://w/outside.txt", text: "x" });
  await ok(alice, { id: "system.files/write" }, { uri: `${SITE}/new.txt`, text: "new" });
  await tab.until(() => Number((tab.model(surfaceId) as Json)?.stale) > 0);
  // the panel's refresh reads it again as alice
  await tab.act(surfaceId, "refresh");
  await tab.until(() =>
    ((tab.model(surfaceId) as Json)?.status?.entries ?? []).some(
      (e: { path: string }) => e.path === "new.txt",
    ),
  );
});
