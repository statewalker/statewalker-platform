// A site's contents on screen: its topics with where their pages stand, the files it reads, and
// each change made through `edit`, asked for in the dialog when it needs words.

import { Subscriber } from "@statewalker/core.host/testing";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { beforeEach, expect, test } from "vitest";
import { EditContents, ReadSite, ShowContents, SiteStatus, websiteView } from "../src/api.js";
import { CONTENTS, type Json, ROOT, SITE, SOURCES, setup } from "./app.js";
import { reset } from "./model.js";

beforeEach(reset);

type App = Awaited<ReturnType<typeof setup>>;
async function page(a: App, user = "alice") {
  if (user === "alice") await a.run(ShowWorkbench);
  const tab = new Subscriber(user, await a.app.connect(user));
  const { surfaceId } = (await a.app.runAs(user, ShowContents, { uri: SITE })) as Json;
  const now = () => tab.model(surfaceId) as Json;
  await tab.until(() => now()?.when);
  const dialog = () => (tab.model(dialogsView(user)) as Json)?.dialog;
  return {
    tab,
    now,
    dialog,
    titles: () => now().topics.map((t: Json) => `${"  ".repeat(t.depth)}${t.title}`),
    at: (title: string) => now().topics.find((t: Json) => t.title === title)?.at,
    act: (action: string, input: object) => tab.act(surfaceId, action, input),
    async answer(title: string, choice: string, text?: string) {
      await tab.until(() => dialog()?.title === title);
      await tab.act(dialogsView(user), "answer", {
        id: dialog().id,
        choice,
        values: text === undefined ? {} : { text },
      });
    },
  };
}

test("a mask that leaves out a folder leaves out, and counts, all it holds", async () => {
  const a = await setup(CONTENTS.replace("!**/drafts/**", "!src/n*"), {
    ...SOURCES,
    "src/notes/2026/may.md": "Nothing.\n",
  });
  const p = await page(a);
  await p.tab.until(() => p.now().sources[0]?.files);
  expect(p.now().sources).toMatchObject([
    { files: "Files: 5" },
    { source: "!src/n*", files: "Files left out: 2" },
  ]);
});

test("the tree, the files and the button; each change shows, and is in the page's text", async () => {
  const a = await setup();
  const p = await page(a);
  // the files are counted once the chain read them
  await p.tab.until(() => p.now().sources[0]?.files);
  expect(p.now()).toMatchObject({
    heading: "Contents of About the works",
    detail: "Pages to write: 2 of 2",
    next: [{ label: "Write", go: "write", at: SITE }],
    sources: [
      { source: "src/**", files: "Files: 4" },
      { source: "!**/drafts/**", files: "Files left out: 1" },
    ],
    when: [{ to: "Only Mark Them" }],
  });
  expect(p.now().topics[0]).toMatchObject({
    title: "Budget",
    description: "what was agreed",
    uri: `${SITE}/budget.md`,
    state: "Planned",
  });
  await p.act("edit", { do: "title", at: p.at("Budget") });
  await p.answer("Rename…", "ok", "The money");
  await p.tab.until(() => p.at("The money"));
  await p.act("edit", { do: "describe", at: p.at("Payments") });
  await p.answer("What should go in “Payments”?", "ok", "by month");
  await p.act("edit", { do: "add", at: p.at("Planning") });
  await p.answer("Add a Page…", "ok", "Permits");
  await p.tab.until(() => p.at("Permits"));
  await p.act("edit", { do: "add", at: p.at("Permits"), under: "yes", page: "no" });
  await p.answer("Add a Section…", "ok", "Refused");
  await p.tab.until(() => p.at("Refused"));
  await p.act("edit", { do: "move", at: p.at("Permits"), to: "up" });
  await p.act("edit", { do: "when" });
  await p.act("edit", { do: "sources" });
  await p.answer("Change the Files…", "ok", "src/plan.md, src/notes/**");
  await p.tab.until(() => p.now().sources[0]?.source === "src/plan.md");
  expect(p.titles()).toEqual(["The money", "  Payments", "Permits", "  Refused", "Planning"]);
  expect(p.now().when[0].to).toBe("Write Them Again");
  expect(await a.read("about/contents.md")).toBe(`---
sources:
  - "src/plan.md"
  - "src/notes/**"
when-files-change: mark
---
# About the works

- [The money](budget.md): what was agreed
  - Payments: by month
- [Permits](permits.md)
  - Refused
- [Planning](planning.md)
`);
}, 60_000);

test("a path with a comma stays one path, given or typed", async () => {
  const a = await setup();
  const p = await page(a);
  const paths = ["**", "!Contracts, private/**"];
  await a.app.run(EditContents, { uri: SITE, do: "sources", sources: paths });
  await p.tab.until(() => p.now().sources[1]?.source === paths[1]);
  await p.act("edit", { do: "sources" });
  await p.answer("Change the Files…", "ok", '"!Contracts, private/**", src/**');
  await p.tab.until(() => p.now().sources[1]?.source === "src/**");
  expect(p.now().sources.map((x: Json) => x.source)).toEqual([paths[1], "src/**"]);
}, 60_000);

test("a page goes only once its removal is confirmed", async () => {
  const a = await setup();
  // no page open: nobody to ask
  const { topics } = await a.run(SiteStatus, { uri: SITE });
  await expect(
    a.run(EditContents, { uri: SITE, do: "remove", at: topics[0].at }),
  ).rejects.toMatchObject({ code: "nobody-to-ask" });
  const p = await page(a);
  const asked = "Remove “Budget” from the contents?";
  await p.act("edit", { do: "remove", at: p.at("Budget") });
  await p.tab.until(() => p.dialog()?.title === asked);
  expect(p.dialog().message).toContain("Topics under it that go too: 1.");
  await p.answer(asked, "cancel");
  await p.tab.until(() => !p.dialog());
  expect(p.titles()).toHaveLength(3);
  await p.act("edit", { do: "remove", at: p.at("Budget") });
  await p.answer(asked, "yes");
  await p.tab.until(() => p.now().topics.length === 1);
}, 60_000);

test("a page renamed or moved is not written again", async () => {
  const a = await setup();
  await a.site();
  const { topics } = await a.run(SiteStatus, { uri: SITE });
  const [budget, , planning] = topics;
  expect(budget).toMatchObject({ depth: 0, title: "Budget", page: `${SITE}/budget.md` });
  await a.run(EditContents, { uri: SITE, do: "title", at: budget.at, title: "Money" });
  await a.run(EditContents, { uri: SITE, do: "move", at: planning.at, to: "up" });
  expect(await a.states()).toEqual({ "budget.md": "current", "planning.md": "current" });
}, 60_000);

test("changes made at once all stay; one on a topic that changed is refused", async () => {
  const a = await setup();
  const add = (title: string) => a.run(EditContents, { uri: SITE, do: "add", title });
  await Promise.all(["A", "B", "C", "D"].map(add));
  const { topics } = await a.run(SiteStatus, { uri: SITE });
  expect(
    topics
      .map((t: Json) => t.title)
      .slice(-4)
      .sort(),
  ).toEqual(["A", "B", "C", "D"]);
  await expect(
    a.run(EditContents, { uri: SITE, do: "title", at: "gone.0", title: "X" }),
  ).rejects.toMatchObject({ code: "changed" });
  // a file nobody linked keeps its name
  await a.write("about/notes.md", "mine");
  await add("Notes");
  expect(await a.read("about/contents.md")).toContain("[Notes](notes-2.md)");
}, 60_000);

test("the contents view opens the website, once a page is written", async () => {
  const a = await setup();
  const p = await page(a);
  expect(p.now().read).toEqual([]);
  await a.site();
  await p.tab.until(() => p.now().read?.length);
  expect(p.now().read).toEqual([{ label: "Read as a Website" }]);
  await p.act("read", {});
  const id = websiteView("alice", SITE);
  await p.tab.until(() => (p.tab.model(id) as Json)?.pages?.length === 2);
  expect(p.now().status).toBe("");
}, 60_000);

test("who may only read sees the tree and changes nothing; who may not see it gets nothing", async () => {
  const a = await setup();
  await a.app.call("share", "bob", "editor");
  await a.app.call("share", "carol", "viewer");
  const carol = await page(a, "carol");
  expect(carol.now()).toMatchObject({ acts: [], next: [] });
  expect(carol.titles()).toHaveLength(3);
  await a.app.call("setRules", [{ path: `${ROOT}/about`, mode: "read", user: "bob" }]);
  const bob = await page(a, "bob");
  expect(bob.now().acts).toEqual([]);
  await expect(
    a.app.runAs("bob", EditContents, { uri: SITE, do: "when", change: "mark" }),
  ).rejects.toMatchObject({ code: "read-only" });
  // hidden while his view is open
  await a.app.call("setRules", [{ path: `${ROOT}/about`, mode: "hidden", user: "bob" }]);
  await a.write("about/contents.md", `${await a.read("about/contents.md")}- [More](more.md)\n`);
  const tab = new Subscriber("bob", await a.app.connect("bob"));
  const id = `site-contents:bob:${encodeURIComponent(SITE)}`;
  await tab.until(() => (tab.model(id) as Json)?.topics?.length === 0);
  expect(JSON.stringify(tab.model(id))).not.toContain("Budget");
  await expect(a.app.runAs("bob", ShowContents, { uri: SITE })).rejects.toThrow(`No ${SITE}`);
}, 60_000);

test("the website: its written pages as each member may read them, drawn again when they change", async () => {
  const a = await setup();
  await a.site();
  await a.app.call("share", "carol", "viewer");
  const open = async (user: string) => {
    const tab = new Subscriber(user, await a.app.connect(user));
    const { surfaceId } = (await a.app.runAs(user, ReadSite, { uri: SITE })) as Json;
    const now = () => tab.model(surfaceId) as Json;
    await tab.until(() => now()?.pages?.length);
    return { tab, now };
  };
  const alice = await open("alice");
  const carol = await open("carol");
  expect(alice.now()).toMatchObject({
    name: "About the works",
    pages: [
      { title: "Budget", file: "budget.md", uri: `${SITE}/budget.md` },
      { title: "Planning", file: "planning.md" },
    ],
  });
  expect(carol.now().next).toEqual([]);
  expect(carol.now().session).not.toBe(alice.now().session);
  expect(alice.now().session).toMatch(/^[a-z0-9-]{6,60}$/);
  const { version } = alice.now();
  await a.app.run(EditContents, { uri: SITE, do: "add", title: "Permits", page: true });
  await a.write("about/permits.md", "# Permits\n\nBy hand.\n");
  await a.write("about/contents.md", `${await a.read("about/contents.md")}\n`);
  await alice.tab.until(() => alice.now().version !== version && alice.now().pages.length === 3);
  await expect(a.app.run(ReadSite, { uri: "resource://notes/src" })).rejects.toThrow();
}, 60_000);
