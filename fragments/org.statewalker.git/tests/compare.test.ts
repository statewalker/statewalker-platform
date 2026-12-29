// A changed file beside its last commit, in org.statewalker.compare: opened from the history view,
// each side read as the member who asks.

import { Subscriber } from "@statewalker/core.host/testing";
import compare from "@statewalker/fragment.compare";
import { Compare, ReadSide, type SideText } from "@statewalker/fragment.compare/api";
import { BaselineOf } from "@statewalker/system.files/api";
import { dialogsView } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { Commit, ID, ShowHistory } from "../src/api.js";
import { RT, start } from "./app.js";
import { folder, git, put } from "./cli.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
type Json = any;

function project() {
  const dir = folder();
  git(dir, "init", "-q", "-b", "main");
  put(dir, "docs/a.txt", "one\n");
  put(dir, "secret/key.txt", "old key\n");
  put(dir, "docs/b #1.txt", "one\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "first");
  put(dir, "docs/a.txt", "one\ntwo\n");
  put(dir, "docs/new.txt", "new\n");
  return dir;
}
const onDisk = (dir: string) => ({ name: "p", files: { backend: "node", root: dir } });
const A = "resource://p/docs/a.txt";

test("the history view opens the comparison of a file's last commit with the file now", async () => {
  const dir = project();
  const { h, bob, ok } = await start([onDisk(dir)], [compare]);
  const tab = new Subscriber("bob", await h.connectWith(bob, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(bob, ShowHistory, { project: "p" });
  await tab.until(() => (tab.model(surfaceId) as Json)?.comparable === true);
  await tab.act(surfaceId, "compare", { path: "docs/a.txt" });
  const before = { uri: A, source: ID, version: "HEAD", label: "Last commit" };
  // the same view again for the same pair, in front on the page that asks
  const view = await ok<{ surfaceId: string }>(bob, Compare, {
    before,
    after: { uri: A },
    page: "p1",
  });
  await tab.until(() => !!(tab.model(view.surfaceId) as Json)?.after);
  await tab.until(() => (tab.model(dialogsView("bob")) as Json)?.focus?.id === view.surfaceId);
  expect(tab.model(view.surfaceId)).toMatchObject({ before, after: { uri: A } });

  const read = (side: object) => ok<SideText>(bob, ReadSide, { side });
  expect(await read(before)).toEqual({ kind: "text", text: "one\n" });
  expect(await read({ uri: A })).toEqual({ kind: "text", text: "one\ntwo\n" });
  // a name an address reads otherwise
  expect(await read({ ...before, uri: "resource://p/docs/b %231.txt" })).toEqual({
    kind: "text",
    text: "one\n",
  });
  const first = git(dir, "rev-parse", "HEAD").trim();
  expect((await read({ uri: A, source: ID, version: first })).text).toBe("one\n");
  // a file the commit does not have
  const added = { uri: "resource://p/docs/new.txt", source: ID, version: "HEAD" };
  expect(await read(added)).toEqual({ kind: "absent" });
  // a commit moves HEAD without a change to the file: the page is told to read again
  const rev = (tab.model(view.surfaceId) as Json).rev;
  await ok(bob, Commit, { project: "p", message: "second" });
  await tab.until(() => (tab.model(view.surfaceId) as Json)?.rev > rev);
  expect((await read(before)).text).toBe("one\ntwo\n");
});

test("a version is read as its caller: neither a hidden file's nor a hidden repository's", async () => {
  const { h, alice, bob, run } = await start([onDisk(project())], [compare]);
  await h.api("runtime", RT, "setRules", [
    { path: "resource://p/secret", mode: "hidden", user: "bob" },
  ]);
  const key = { uri: "resource://p/secret/key.txt", source: ID, version: "HEAD" };
  expect((await run<SideText>(alice, ReadSide, { side: key })).value?.text).toBe("old key\n");
  expect((await run(bob, ReadSide, { side: key })).status).toBe(404);
  expect((await run(bob, Compare, { before: key, after: { uri: A } })).status).toBe(404);
  await h.api("runtime", RT, "setRules", [
    { path: "resource://p/.git", mode: "hidden", user: "bob" },
  ]);
  const a = { uri: A, source: ID, version: "HEAD" };
  expect((await run(bob, ReadSide, { side: a })).status).toBe(404);
});

test("without the compare fragment, the view offers no comparison", async () => {
  const { h, bob, ok } = await start([onDisk(project())]);
  const tab = new Subscriber("bob", await h.connectWith(bob, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(bob, ShowHistory, { project: "p" });
  await tab.until(() => typeof (tab.model(surfaceId) as Json)?.comparable === "boolean");
  expect((tab.model(surfaceId) as Json).comparable).toBe(false);
});

test("the editor compares a file with the last commit's, for who may read the repository", async () => {
  const dir = folder();
  git(dir, "init", "-q", "-b", "main");
  put(dir, "a.txt", "one\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "first");
  put(dir, "a.txt", "two\n");
  put(dir, "new.txt", "new\n");
  const { alice, agent, ok, run } = await start([
    { name: "p", files: { backend: "node", root: dir } },
  ]);
  const uri = "resource://p/a.txt";
  expect(await ok(alice, BaselineOf, { uri })).toEqual({ text: "one\n" });
  expect(await ok(alice, BaselineOf, { uri: "resource://p/new.txt" })).toEqual({});
  expect((await run(agent, BaselineOf, { uri })).status).toBe(403);
});
