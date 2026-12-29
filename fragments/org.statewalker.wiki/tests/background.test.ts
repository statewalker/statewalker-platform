// The wikis' part of the search index follows their pages by itself (src/background.ts): a change
// has the build fragment's chain index it, with no search asking. On the wiki's test application
// (tests/app.ts), driven through its commands as every caller runs them, through the edge.

import { Status } from "@statewalker/fragment.search/api";
import { Delete, Rename, WriteFile } from "@statewalker/system.files/api";
import { ListJobs } from "@statewalker/system.jobs/api";
import { expect, test } from "vitest";
import { ID, ListWikis, SearchWiki } from "../src/api.js";
import { type Json, type Ok, start } from "./app.js";

/** Waits until `check` holds (polled), or fails after `ms`. */
async function until(check: () => Promise<boolean>, ms = 20_000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("Timed out");
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** The documents the index holds of each wiki: counting them brings nothing up to date. */
const counts = async (ok: Ok): Promise<Record<string, number>> =>
  Object.fromEntries(
    ((await ok(ListWikis)).wikis as Json[]).map((w) => [w.id as string, w.documents as number]),
  );
const holds = (ok: Ok, wiki: string, documents: number) =>
  until(async () => (await counts(ok))[wiki] === documents);

const alice = async () => {
  const s = await start();
  return { ...s, ok: s.as(s.alice) };
};

test("a change to a wiki's pages is indexed with no search, and with no job of the wiki's", async () => {
  const { ok } = await alice();
  await ok(WriteFile, {
    uri: "resource://notes/guide/setup.md",
    text: "# Setup\nThe vector index.",
  });
  await holds(ok, "notes/guide", 1);
  expect(((await ok(ListJobs)).jobs as Json[]).filter((j) => j.fragment === ID)).toEqual([]);
  expect((await ok(SearchWiki, { query: "vector" })).results[0]).toMatchObject({
    wiki: "notes/guide",
    path: "setup.md",
  });
}, 60_000);

test("later changes, deletions and other wikis are followed too", async () => {
  const { ok } = await alice();
  await ok(WriteFile, { uri: "resource://notes/guide/a.md", text: "# A\nApples." });
  await holds(ok, "notes/guide", 1);
  await ok(WriteFile, { uri: "resource://notes/guide/b.md", text: "# B\nBananas." });
  await holds(ok, "notes/guide", 2);
  await Promise.all([
    ok(Delete, { uri: "resource://notes/guide/b.md", confirm: false }),
    ok(WriteFile, { uri: "resource://notes/recipes/c.md", text: "# C\nCherries." }),
  ]);
  await holds(ok, "notes/guide", 1);
  await holds(ok, "notes/recipes", 1);
  expect((await ok(SearchWiki, { query: "bananas" })).results).toEqual([]);
}, 60_000);

test("a project made or renamed inside a wiki is followed in its turn", async () => {
  const { ok } = await alice();
  await ok(WriteFile, { uri: "resource://notes/guide/a.md", text: "# A\nApples." });
  await holds(ok, "notes/guide", 1);
  await ok(WriteFile, {
    uri: "resource://notes/guide/inner/.project/manifest.json",
    text: JSON.stringify({ name: "Inner", natures: [] }),
  });
  await ok(WriteFile, { uri: "resource://notes/guide/inner/b.md", text: "# B\nBananas." });
  await holds(ok, "notes/guide", 2);
  // renamed, it is another project: no `.project` file is reported
  await ok(Rename, { uri: "resource://notes/guide/inner", name: "other" });
  await until(async () => {
    const { indexes } = await ok(Status, { under: "resource://notes/guide/other" });
    return (indexes as Json[]).reduce((n, i) => n + i.documents, 0) === 1;
  });
}, 60_000);

test("a file at the top or in a dot folder is of no wiki: nothing is asked for", async () => {
  const { ok } = await alice();
  await ok(WriteFile, { uri: "resource://notes/top.md", text: "# Top" });
  await ok(WriteFile, { uri: "resource://notes/.drafts/x.md", text: "# Draft" });
  await new Promise((r) => setTimeout(r, 500));
  expect(await counts(ok)).toEqual({});
}, 60_000);

test("search stays filtered per caller", async () => {
  const { ok, as, bob, agent, owner } = await alice();
  await owner("setRules", [
    { path: "resource://notes/secret", mode: "hidden", role: "viewer" },
    { path: "resource://notes/private", mode: "hidden", agent: true },
  ]);
  for (const wiki of ["secret", "private", "guide"])
    await ok(WriteFile, { uri: `resource://notes/${wiki}/a.md`, text: "# A\nVector." });
  for (const wiki of ["secret", "private", "guide"]) await holds(ok, `notes/${wiki}`, 1);
  const wikisOf = async (who: Ok) =>
    ((await who(SearchWiki, { query: "vector" })).results as Json[]).map((r) => r.wiki).sort();
  expect(await wikisOf(ok)).toEqual(["notes/guide", "notes/private", "notes/secret"]);
  expect(await wikisOf(as(bob))).toEqual(["notes/guide", "notes/private"]);
  expect(await wikisOf(as(agent))).toEqual(["notes/guide", "notes/secret"]);
}, 60_000);

test("after a sleep, the next change is followed again", async () => {
  const { ok, h } = await alice();
  await ok(WriteFile, { uri: "resource://notes/guide/a.md", text: "# A\nOne." });
  await holds(ok, "notes/guide", 1);
  await h.sleep();
  await ok(WriteFile, { uri: "resource://notes/guide/b.md", text: "# B\nTwo." });
  await holds(ok, "notes/guide", 2);
}, 60_000);

test("a wiki and a page whose names an address reads otherwise are followed", async () => {
  const { ok } = await alice();
  await ok(WriteFile, { uri: "resource://notes/guide %231/50%25.md", text: "# A\nApples." });
  await holds(ok, "notes/guide #1", 1);
  expect((await ok(SearchWiki, { query: "apples", wiki: "notes/guide #1" })).results).toMatchObject(
    [{ wiki: "notes/guide #1", uri: "resource://notes/guide %231/50%25.md", path: "50%.md" }],
  );
}, 60_000);
