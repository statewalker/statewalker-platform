// The collections on their own test application, with the search beside them: a collection is made,
// listed and changed as a file of a project; its documents are those the caller may read, each with
// what the search has of it; an agent held to a collection reaches nothing else.

import "@statewalker/core.host.node/backends";
import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { commandsOf } from "@statewalker/core.sdk";
import { asAgent, withinFiles } from "@statewalker/core.sdk/access/tokens";
import { Reindex, Search } from "@statewalker/fragment.search/api";
import {
  Delete,
  FileActionsFor,
  OpenResource,
  ReadFile,
  WriteFile,
} from "@statewalker/system.files/api";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";

const all = (...dirs: string[]) =>
  Promise.all(dirs.map((dir) => fragmentPackage(new URL(`../../${dir}/`, import.meta.url))));
const base = await all(
  "system.l10n",
  "system.workbench",
  "system.files",
  "org.statewalker.collections",
);
const search = await all(
  "org.statewalker.markdown",
  "org.statewalker.build",
  "org.statewalker.search",
);
const N = "resource://notes";
const PAPERS = `${N}/collections/my-papers.collection.json`;

async function start(fragments = base) {
  const app = await testApplication(fragments, { owner: "alice" });
  const write = (path: string, text: string) => app.run(WriteFile, { uri: `${N}/${path}`, text });
  for (const path of ["papers/a.md", "papers/b.pdf", "papers/drafts/c.md", "plan.md"])
    await write(path, `# About ${path}\n\nzebra\n`);
  return { app, write, c: commandsOf(app, api) };
}
const pathsOf = ({ documents }: { documents: { path: string }[] }) => documents.map((d) => d.path);

test("a collection is made as a file, listed, changed, and gone with its file", async () => {
  const { app, c } = await start();
  const made = await c.makeCollection({
    title: " My Papers ",
    // as a person, an agent's file tools and a URI name them
    files: ["notes/papers", "!/notes/papers/drafts/", "resource://notes/papers"],
  });
  const files = ["notes/papers", "!notes/papers/drafts/"];
  expect(made).toEqual({ uri: PAPERS, title: "My Papers", files });
  const { text } = await app.run(ReadFile, { uri: PAPERS });
  expect(JSON.parse(text ?? "")).toEqual({ title: "My Papers", files });
  app.sleep();
  expect(await c.listCollections({})).toEqual({ collections: [made] });
  expect(await c.getCollection({ collection: PAPERS })).toEqual(made);
  expect(pathsOf(await c.listDocuments({ collection: PAPERS }))).toEqual([
    "notes/papers/a.md",
    "notes/papers/b.pdf",
  ]);
  const changed = await c.changeCollection({
    collection: PAPERS,
    title: "Markdown",
    add: ["notes/**/*.md"],
    remove: ["/notes/papers"],
  });
  expect(changed).toEqual({
    uri: PAPERS,
    title: "Markdown",
    files: ["!notes/papers/drafts/", "notes/**/*.md"],
  });
  expect(pathsOf(await c.listDocuments({ collection: PAPERS }))).toEqual([
    "notes/papers/a.md",
    "notes/plan.md",
  ]);
  await app.run(Delete, { uri: PAPERS, confirm: false } as never);
  expect(await c.listCollections({})).toEqual({ collections: [] });
}, 60_000);

/** Answers the question on `user`'s page, once it is there: `title` is its title. */
async function answer(tab: Subscriber, user: string, title: string, choice = "yes") {
  const box = dialogsView(user);
  // biome-ignore lint/suspicious/noExplicitAny: a view's data
  const dialog = (): any => tab.model(box)?.dialog;
  await tab.until(() => dialog()?.title === title);
  await tab.act(box, "answer", { id: dialog().id, choice, values: {} });
}

test("a collection is deleted once its question is answered; its notice's Undo brings it back as it was", async () => {
  const { app, c } = await start();
  await app.run(ShowWorkbench);
  const tab = new Subscriber("alice", await app.connect("alice"));
  const made = await c.makeCollection({ title: "My Papers", files: ["notes/papers"] });
  const kept = c.removeCollection({ collection: PAPERS });
  await answer(tab, "alice", "Delete the collection “My Papers”?", "cancel");
  expect(await kept).toEqual({ cancelled: true });
  expect(await c.listCollections({})).toEqual({ collections: [made] });
  const gone = c.removeCollection({ collection: PAPERS });
  await answer(tab, "alice", "Delete the collection “My Papers”?");
  await gone;
  expect(await c.listCollections({})).toEqual({ collections: [] });
  // biome-ignore lint/suspicious/noExplicitAny: a view object's data model is any JSON
  const notice = () => (tab.model(dialogsView("alice")) as any)?.notifications?.[0];
  await tab.until(() => notice());
  expect(notice().message).toBe("Collection deleted: My Papers");
  const [{ command, args }] = notice().actions;
  await tab.act(dialogsView("alice"), "run", { command, args });
  await expect.poll(() => c.listCollections({})).toEqual({ collections: [made] });
  // one there already is not written over
  await expect(c.restoreCollection(args)).rejects.toMatchObject({ code: "exists" });
  await expect(c.removeCollection({ collection: `${N}/plan.md` })).rejects.toMatchObject({
    code: "not-a-collection",
  });
}, 60_000);

test("one written by hand comes back as it was, whatever its title and what else it holds", async () => {
  const { app, c } = await start();
  await app.run(ShowWorkbench);
  const tab = new Subscriber("alice", await app.connect("alice"));
  const text = JSON.stringify({ title: "", files: ["notes/papers"], color: "green" });
  await app.run(WriteFile, { uri: PAPERS, text } as never);
  await c.removeCollection({ collection: PAPERS, confirm: false });
  // biome-ignore lint/suspicious/noExplicitAny: a view object's data model is any JSON
  const notice = () => (tab.model(dialogsView("alice")) as any)?.notifications?.[0];
  await tab.until(() => notice());
  const [{ command, args }] = notice().actions;
  await tab.act(dialogsView("alice"), "run", { command, args });
  await expect
    // biome-ignore lint/suspicious/noExplicitAny: what a command answers is any JSON here
    .poll(async () => ((await app.run(ReadFile, { uri: PAPERS } as never)) as any)?.text)
    .toBe(text);
  await expect(c.restoreCollection({ collection: PAPERS, text: "no" })).rejects.toMatchObject({
    code: "not-a-collection",
  });
}, 60_000);

test("a line that finds nothing is told, with the file it may have meant", async () => {
  const { c } = await start();
  const files = ["notes/plan.md", "a.md", "notes/typo.docx", "notes/**/*.xlsx", "!notes/none"];
  await c.makeCollection({ title: "My Papers", files: ["notes/papers", ...files] });
  const { nothing } = await c.listDocuments({ collection: PAPERS });
  expect(nothing).toEqual([
    { file: "a.md", instead: "notes/papers/a.md" },
    { file: "notes/typo.docx" },
    { file: "notes/**/*.xlsx" },
  ]);
}, 60_000);

test("files are added from their menu to a collection, or to a new one", async () => {
  const { app, c } = await start();
  await app.run(ShowWorkbench);
  const tab = new Subscriber("alice", await app.connect("alice"));
  // biome-ignore lint/suspicious/noExplicitAny: a view object's data model is any JSON
  const dialog = () => (tab.model(dialogsView("alice")) as any)?.dialog;
  const answer = (values: object) =>
    tab.act(dialogsView("alice"), "answer", { id: dialog().id, choice: "ok", values });
  const plan = `${N}/plan.md`;
  const { actions } = await app.run(FileActionsFor, { uris: [plan] });
  const add = actions.find((a: { command: string }) => a.command === api.AddTo.id);
  expect(add).toMatchObject({ title: "Add to Collection…", args: { uris: [plan] } });
  const first = c.addTo({ uris: [plan] });
  await tab.until(() => dialog());
  expect(dialog().message).toBe("plan.md");
  await answer({ title: " " });
  await tab.until(() => dialog()?.problem);
  await answer({ title: "My Papers" });
  expect(await first).toEqual({ collection: PAPERS });
  // biome-ignore lint/suspicious/noExplicitAny: a view object's data model is any JSON
  const notes = () => ((tab.model(dialogsView("alice")) as any)?.notifications ?? []) as any[];
  await tab.until(() => notes().length);
  expect(notes()[0]).toMatchObject({
    message: "Added to the collection “My Papers”: plan.md",
    actions: [{ label: "Open", args: { uri: PAPERS } }],
  });
  const second = c.addTo({ uris: [`${N}/papers`] });
  await tab.until(() => dialog()?.inputs.length === 2);
  await answer({ collection: PAPERS, title: "" });
  await second;
  expect((await c.getCollection({ collection: PAPERS })).files).toEqual([
    "notes/plan.md",
    "notes/papers",
  ]);
}, 60_000);

test("a collection's own folder is made once, beside its file, and taken", async () => {
  const { app, write, c } = await start();
  await c.makeCollection({ title: "My Papers", files: ["notes/**/*.pdf"] });
  const folder = `${N}/collections/my-papers`;
  expect(await c.ownFolder({ collection: PAPERS })).toEqual({ folder });
  await write("collections/my-papers/new.md", "# New");
  expect(await c.ownFolder({ collection: PAPERS })).toEqual({ folder });
  const { collection, documents } = await c.listDocuments({ collection: PAPERS });
  expect(collection.files).toEqual(["notes/**/*.pdf", "notes/collections/my-papers"]);
  expect(pathsOf({ documents })).toEqual([
    "notes/collections/my-papers/new.md",
    "notes/papers/b.pdf",
  ]);
  await app.call("share", "bob", "viewer");
  await expect(app.runAs("bob", api.OwnFolder, { collection: PAPERS })).rejects.toThrow();
}, 60_000);

test("a collection that leaves its own folder out: nothing is added to it", async () => {
  const { c } = await start();
  for (const [i, out] of ["!notes/collections", "!notes/**/own-1/**"].entries()) {
    const files = ["notes/**", out];
    const { uri } = await c.makeCollection({ title: `Own ${i}`, files });
    await expect(c.ownFolder({ collection: uri })).rejects.toMatchObject({ code: "left-out" });
    expect((await c.getCollection({ collection: uri })).files).toEqual(files);
  }
}, 60_000);

test("a collection made with nothing named takes what is added to its own folder", async () => {
  const { app, write, c } = await start();
  const made = await c.makeCollection({ title: "New roof", files: [] });
  const uri = `${N}/collections/new-roof.collection.json`;
  expect(made).toEqual({ uri, title: "New roof", files: ["notes/collections/new-roof"] });
  expect(pathsOf(await c.listDocuments({ collection: uri }))).toEqual([]);
  expect(await c.ownFolder({ collection: uri })).toEqual({ folder: `${N}/collections/new-roof` });
  await write("collections/new-roof/a.md", "x");
  expect(pathsOf(await c.listDocuments({ collection: uri }))).toEqual([
    "notes/collections/new-roof/a.md",
  ]);
  // who writes nowhere makes none
  await app.call("share", "bob", "viewer");
  await expect(app.runAs("bob", api.MakeCollection, { title: "x", files: [] })).rejects.toThrow();
});

test("what is refused", async () => {
  const { app, write, c } = await start();
  const make = (files: string[], title = "x") => c.makeCollection({ title, files });
  for (const file of ["*/papers", "/", "../x", "!"])
    await expect(make([file]), file).rejects.toMatchObject({ code: "not-a-path", data: { file } });
  await expect(make(["!notes/papers"])).rejects.toMatchObject({ code: "not-a-path" });
  await expect(make(["nowhere/papers"])).rejects.toMatchObject({ code: "not-a-path" });
  await make(["notes/papers"]);
  await expect(make(["notes/plan.md"], "X!")).rejects.toMatchObject({ code: "exists" });
  const collection = `${N}/collections/none.collection.json`;
  await expect(c.listDocuments({ collection })).rejects.toMatchObject({ code: "not-found" });
  // a file changed by hand: one path that can't be read, and nothing of it is
  for (const text of [
    "{",
    "[]",
    '{"title":"x","files":["notes",1]}',
    '{"title":"x","files":["*"]}',
  ])
    await write("collections/none.collection.json", text).then(() =>
      expect(c.listDocuments({ collection }), text).rejects.toMatchObject({
        code: "not-a-collection",
      }),
    );
  await expect(c.listDocuments({ collection: `${N}/plan.md` })).rejects.toMatchObject({
    code: "not-a-collection",
  });
  expect((await c.listCollections({})).collections).toHaveLength(1);
  const many = Array.from({ length: api.MAX_FILES }, (_, i) => `notes/${i}`);
  const x = `${N}/collections/x.collection.json`;
  await expect(c.changeCollection({ collection: x, add: many })).rejects.toMatchObject({
    code: "too-many",
  });
  await expect(app.runAs("mallory", api.ListCollections, {})).rejects.toThrow();
}, 60_000);

test("a member is told of the documents they may read, and no others", async () => {
  const { app, c } = await start();
  await c.makeCollection({ title: "My Papers", files: ["notes/papers"] });
  await c.makeCollection({ title: "Secret", files: ["notes/plan.md"] });
  await app.call("share", "bob", "viewer");
  await app.call("setRules", [
    { path: `${N}/papers/drafts`, mode: "hidden", user: "bob" },
    { path: `${N}/collections/secret.collection.json`, mode: "hidden", user: "bob" },
  ]);
  const bobs = await app.runAs("bob", api.ListDocuments, { collection: PAPERS });
  expect(pathsOf(bobs)).toEqual(["notes/papers/a.md", "notes/papers/b.pdf"]);
  const { collections } = await app.runAs("bob", api.ListCollections, {});
  expect(collections.map((one: api.Collection) => one.title)).toEqual(["My Papers"]);
  await expect(
    app.runAs("bob", api.ListDocuments, {
      collection: `${N}/collections/secret.collection.json`,
    }),
  ).rejects.toMatchObject({ code: "not-found" });
  // a viewer changes none
  await expect(
    app.runAs("bob", api.ChangeCollection, { collection: PAPERS, title: "Mine" }),
  ).rejects.toThrow();
}, 60_000);

test("each document says what the search has of it", async () => {
  const { app, write, c } = await start([...base, ...search]);
  await write("papers/big.zip", "PK");
  await c.makeCollection({ title: "My Papers", files: ["notes/papers"] });
  const states = async () =>
    Object.fromEntries(
      (await c.listDocuments({ collection: PAPERS })).documents.map((d) => [
        d.path.slice("notes/papers/".length),
        d.reason ?? d.state,
      ]),
    );
  await app.run(Reindex, { under: N });
  expect(await states()).toEqual({
    "a.md": "read",
    "b.pdf": "read",
    "big.zip": "kind",
    "drafts/c.md": "read",
  });
}, 60_000);

test("an agent held to a collection finds and reads its documents alone", async () => {
  const { app, c } = await start([...base, ...search]);
  const { uri, files } = await c.makeCollection({
    title: "My Papers",
    files: ["notes/papers", "!notes/papers/drafts"],
  });
  const token = withinFiles(asAgent(await app.host.login("alice"), "assistant"), files);
  const run = async (command: { id: string }, args: object, by = token) => {
    const res = await app.host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${by}` },
        body: JSON.stringify({ name: app.runtime, args: [command.id, args] }),
      }),
    );
    // biome-ignore lint/suspicious/noExplicitAny: an answer is any JSON
    return (await res.json()) as any;
  };
  const { value } = await run(Search, { query: "zebra" });
  expect(value.results.map((r: { path: string }) => r.path)).toEqual([
    "papers/a.md",
    "papers/b.pdf",
  ]);
  expect((await run(ReadFile, { uri: `${N}/papers/a.md` })).value.text).toContain("zebra");
  expect((await run(ReadFile, { uri: `${N}/plan.md` })).value?.text || "").toBe("");
  // an agent that may read the collection's file finds it
  const own = withinFiles(asAgent(await app.host.login("alice"), "assistant"), ["notes"]);
  expect((await run(api.ListCollections, {}, own)).value.collections).toMatchObject([{ uri }]);
}, 60_000);

test("an agent held to a whole project can't choose there what it is held to", async () => {
  const { app, c } = await start();
  const { uri, files } = await c.makeCollection({ title: "My Papers", files: ["notes"] });
  const token = withinFiles(asAgent(await app.host.login("alice"), "assistant"), [
    ...files,
    `!**/*${api.SUFFIX}`,
  ]);
  const run = async (command: { id: string }, args: object) => {
    const res = await app.host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: app.runtime, args: [command.id, args] }),
      }),
    );
    return res.ok;
  };
  const wider = JSON.stringify({ title: "My Papers", files: ["notes", "work"] });
  expect(await run(WriteFile, { uri: `${N}/new.md`, text: "x" })).toBe(true);
  expect(await run(api.ChangeCollection, { collection: uri, add: ["work"] })).toBe(false);
  expect(await run(WriteFile, { uri, text: wider })).toBe(false);
  expect(await run(Delete, { uri })).toBe(false);
  expect((await c.getCollection({ collection: uri })).files).toEqual(["notes"]);
}, 60_000);

test("its file opens as its documents, and a change of it reaches the view", async () => {
  const { app, c } = await start();
  await c.makeCollection({ title: "My Papers", files: ["notes/papers"] });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await app.run(OpenResource, { uri: PAPERS });
  await tab.until(() => tab.model(surfaceId)?.rev);
  expect(tab.components(surfaceId)).toContainEqual({
    id: "collection",
    component: api.COLLECTION_PANEL,
  });
  const { rev } = tab.model(surfaceId);
  // it says nothing of what is in it: the page asks as its member
  expect(JSON.stringify(tab.model(surfaceId))).not.toContain("notes/papers/a.md");
  await c.changeCollection({ collection: PAPERS, add: ["notes/plan.md"] });
  await tab.until(() => tab.model(surfaceId).rev !== rev);
  const list = await c.showCollections({});
  await tab.until(() => tab.model(list.surfaceId)?.labels);
  // a collection made elsewhere (an agent, a chat, by hand) reaches the open list
  const { rev: listed } = tab.model(list.surfaceId);
  await c.makeCollection({ title: "Another one", files: ["notes/plan.md"] });
  await tab.until(() => tab.model(list.surfaceId).rev !== listed);
}, 60_000);

test("agents and MCP make, list and change collections; opening the view is a person's", async () => {
  const { app } = await start();
  const tools = ((await app.call("tools")) as { name: string }[])
    .map((t) => t.name)
    .filter((name) => name.startsWith("org_statewalker_collections__"))
    .sort();
  expect(tools).toEqual(
    ["change", "documents", "list", "make"].map((n) => `org_statewalker_collections__${n}`),
  );
}, 60_000);
