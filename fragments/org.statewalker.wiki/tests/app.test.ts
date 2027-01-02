// The wiki on its own test application (statewalker-platform#338): the fragment, the files whose
// projects' top-level folders are its wikis, the assistant and the chat whose sessions it joins
// (an agent plugin), and what they require (system.l10n, system.workbench, system.agents).
// Tested through its commands, as every caller runs them, signed in through the edge (its
// language, with its sidecar: apps/chat's tests).

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { defineFragment, isFail, provide, withServer } from "@statewalker/core.sdk";
import assistantRuntime from "@statewalker/fragment.assistant";
import { FirstQuestions } from "@statewalker/fragment.assistant/api";
import { server as assistantServer } from "@statewalker/fragment.assistant/server";
import chatRuntime from "@statewalker/fragment.chat";
import { server as chatServer } from "@statewalker/fragment.chat/server";
import searchRuntime from "@statewalker/fragment.search";
import { Search, Status, Unread } from "@statewalker/fragment.search/api";
import { server as searchServer } from "@statewalker/fragment.search/server";
import agentsRuntime from "@statewalker/system.agents";
import agentsPackage from "@statewalker/system.agents/package.json" with { type: "json" };
import { server as agentsServer } from "@statewalker/system.agents/server";
import filesRuntime from "@statewalker/system.files";
import { Delete, MarkdownAdapter, WriteFile } from "@statewalker/system.files/api";
import { textDocument, Unreadable } from "@statewalker/system.files/content";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, FindThings, ShowWorkbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import {
  Ask,
  DeleteSnapshot,
  GetSnapshot,
  ListSnapshots,
  ListWikis,
  Reindex,
  RestoreSnapshot,
  SaveAnswer,
  SearchWiki,
  ShowWiki,
  wikiView,
} from "../src/api.js";
import { WIKI_EXTENSIONS } from "../src/index-core.js";
import { build, markdown } from "./app-catalog.js";

// its runtime half and its server part, paired by its package's entries (`.`, `./server`)
const wiki = await fragmentPackage(new URL("..", import.meta.url));

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);
const search = withServer(searchRuntime, searchServer);
// the assistant's and the chat's runtime halves and their server parts, built apart: paired
const assistant = withServer(assistantRuntime, assistantServer);
const chat = withServer(chatRuntime, chatServer);
// system.agents' halves are built apart: its runtime half, its server part, its version
const agents = withServer(agentsRuntime, agentsServer, { version: agentsPackage.version });

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const fragments = () => [
  l10n,
  workbench,
  files,
  markdown,
  build,
  search,
  agents,
  assistant,
  chat,
  wiki,
];

async function wikiRuntime() {
  const app = await testApplication(fragments());
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  await run(WriteFile, {
    uri: "resource://notes/guide/setup.md",
    text: "# Install\nRun the installer, then restart.\n\n# Vector index\nThe vector index persists embeddings to disk.\n",
  });
  await run(WriteFile, {
    uri: "resource://notes/guide/faq/sky.txt",
    text: "Why is the sky blue?\n\nBecause of Rayleigh scattering.",
  });
  await run(WriteFile, { uri: "resource://notes/guide/.project/secret.md", text: "# Rayleigh" });
  await run(WriteFile, { uri: "resource://notes/guide/photo.pdf", text: "Rayleigh\0" });
  await run(WriteFile, {
    uri: "resource://notes/recipes/bread.md",
    text: "# Bread\nFlour, water.",
  });
  await run(WriteFile, { uri: "resource://notes/top.md", text: "# Rayleigh at the top" });
  return { app, run };
}

test("an application with the wiki but not the search fragment fails clearly", async () => {
  await expect(
    testApplication([l10n, workbench, files, agents, assistant, chat, wiki]),
  ).rejects.toThrow(/requires command "org\.statewalker\.search\/search"/);
});

test("every top-level folder of a project is a wiki; dot folders and files at the top are not", async () => {
  const { run } = await wikiRuntime();
  const { wikis } = await run(ListWikis);
  expect(wikis.map((w: Json) => w.id)).toEqual(["notes/guide", "notes/recipes"]);
  expect(wikis[0]).toMatchObject({ uri: "resource://notes/guide", title: "guide" });
});

test("a new chat is offered questions about the documents, never about hidden or other files", async () => {
  const { run } = await wikiRuntime();
  expect(await run(FirstQuestions)).toEqual({
    questions: ["What is guide about?", "What is recipes about?"],
  });
  for (const uri of ["guide/Dupont - offer.md", "guide/Dupont - notes.md", "guide/.x/Roux - a.md"])
    await run(WriteFile, { uri: `resource://notes/${uri}`, text: "# x" });
  await run(WriteFile, { uri: "resource://notes/guide/2026-Q3.pdf", text: "not searched" });
  expect(await run(FirstQuestions)).toEqual({ questions: ["What's the status of Dupont?"] });
});

test("a search indexes the wiki first: sections of its Markdown and text files, cited", async () => {
  const { run } = await wikiRuntime();
  const { results } = await run(SearchWiki, { query: "vector index", wiki: "notes/guide" });
  // a link that works outside the wiki, in a chat's answer and the note kept of it
  // (statewalker-platform#1167)
  expect(results[0].cite).toBe("[Vector index](resource://notes/guide/setup.md#vector-index)");
  expect(results[0]).toMatchObject({
    wiki: "notes/guide",
    uri: "resource://notes/guide/setup.md",
    path: "setup.md",
    section: "vector-index",
    title: "Vector index",
    cite: "[[/setup.md#vector-index]]",
    startLine: 4,
  });
  expect(results[0].snippet).toContain("persists embeddings");
  // nested files count; dot folders, other files and files outside the wiki do not
  const rayleigh = await run(SearchWiki, { query: "rayleigh" });
  expect(rayleigh.results.map((r: Json) => r.uri)).toEqual(["resource://notes/guide/faq/sky.txt"]);
  // every wiki without `wiki`; none matching, nothing
  expect((await run(SearchWiki, { query: "flour" })).results[0].wiki).toBe("notes/recipes");
  expect((await run(SearchWiki, { query: "kubernetes" })).results).toEqual([]);
  await expect(run(SearchWiki, { query: "x", wiki: "notes/none" })).rejects.toThrow(/no wiki/i);
});

test("the index follows the files: a change re-indexes that file, a deletion drops it", async () => {
  const { app, run } = await wikiRuntime();
  // the writes started a background job too (tests/reindex-job.test.ts): either added them
  const first = await run(Reindex, { wiki: "notes/guide" });
  expect(first.wikis[0]).toMatchObject({ id: "notes/guide", documents: 2, updated: 0 });
  // nothing changed: nothing read again
  expect((await run(Reindex, { wiki: "notes/guide" })).wikis[0]).toMatchObject({
    added: 0,
    updated: 0,
    removed: 0,
  });
  await run(WriteFile, {
    uri: "resource://notes/guide/setup.md",
    text: "# Install\nUse the package manager.\n",
  });
  await run(Delete, { uri: "resource://notes/guide/faq/sky.txt", confirm: false });
  app.sleep(); // the index is kept in the fragment's instance
  const { results } = await run(SearchWiki, { query: "package manager" });
  expect(results[0]).toMatchObject({ path: "setup.md", section: "install" });
  expect((await run(SearchWiki, { query: "vector" })).results).toEqual([]);
  expect((await run(SearchWiki, { query: "rayleigh" })).results).toEqual([]);
  const { wikis } = await run(ListWikis);
  expect(wikis.find((w: Json) => w.id === "notes/guide")).toMatchObject({ documents: 1 });
});

test("the wiki's index is the search fragment's: what one indexed, the other finds", async () => {
  const { run } = await wikiRuntime();
  // the search fragment indexes the project: the wiki has nothing left to add
  const found = await run(Search, { query: "rayleigh", under: "resource://notes/guide" });
  expect(found.results.map((r: Json) => r.uri)).toEqual(["resource://notes/guide/faq/sky.txt"]);
  expect((await run(Reindex, { wiki: "notes/guide" })).wikis[0]).toMatchObject({
    documents: 2,
    added: 0,
    updated: 0,
    removed: 0,
  });
  const { indexes } = await run(Status, { under: "resource://notes/guide" });
  expect(indexes[0]).toMatchObject({ project: "resource://notes", documents: 2 });
});

test("search is an agent's and MCP's read", async () => {
  const { app, run } = await wikiRuntime();
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools).toEqual(
    expect.arrayContaining(["org_statewalker_wiki__search", "org_statewalker_wiki__wikis"]),
  );
  expect(tools).not.toContain("org_statewalker_wiki__reindex");
  // a chat session's agent calls it, told by the wiki's instructions: apps/chat/tests/agents.test.ts
  expect((await run(SearchWiki, { query: "rayleigh" })).results[0].cite).toContain(
    "/faq/sky.txt#p",
  );
});

test("a search answers only what the caller may read: hidden documents and wikis are not there", async () => {
  const app = await testApplication(fragments(), { owner: "alice" });
  const alice = "alice";
  const bob = "bob";
  const call = (user: string, method: string, ...args: unknown[]) =>
    app.callAs(user, method, ...args);
  const run = (user: string, command: { id: string }, args: object = {}) =>
    app.runAs(user, command, args);
  await run(alice, WriteFile, {
    uri: "resource://notes/guide/open.md",
    text: "# Plan\nOpen plan.",
  });
  await run(alice, WriteFile, {
    uri: "resource://notes/guide/private/plan.md",
    text: "# Plan\nSecret plan.",
  });
  await run(alice, WriteFile, { uri: "resource://notes/secret/plan.md", text: "# Plan\nHidden." });
  await call(alice, "share", "bob", "viewer");
  await call(alice, "setRules", [
    { path: "resource://notes/guide/private", mode: "hidden", role: "viewer" },
    { path: "resource://notes/secret", mode: "hidden", role: "viewer" },
  ]);
  // alice indexes and finds all three
  expect((await run(alice, SearchWiki, { query: "plan" })).results).toHaveLength(3);
  // bob, a viewer, finds only the open one, and the hidden folder is no wiki to him
  const seen = await run(bob, SearchWiki, { query: "plan" });
  expect(seen.results.map((r: Json) => r.uri)).toEqual(["resource://notes/guide/open.md"]);
  expect((await run(bob, ListWikis)).wikis.map((w: Json) => w.id)).toEqual(["notes/guide"]);
  await expect(run(bob, SearchWiki, { query: "plan", wiki: "notes/secret" })).rejects.toThrow(
    /no wiki/i,
  );
  // no first question names a folder hidden from him
  expect(await run(alice, FirstQuestions)).toEqual({
    questions: ["What is guide about?", "What is secret about?"],
  });
  expect(await run(bob, FirstQuestions)).toEqual({ questions: ["What is guide about?"] });
  // the project around a wiki hidden from him: that wiki is searched all the same
  await call(alice, "setRules", [
    { path: "resource://notes", mode: "hidden", role: "viewer" },
    { path: "resource://notes/guide", mode: "read", role: "viewer" },
    { path: "resource://notes/guide/private", mode: "hidden", role: "viewer" },
  ]);
  expect((await run(bob, SearchWiki, { query: "plan" })).results.map((r: Json) => r.uri)).toEqual([
    "resource://notes/guide/open.md",
  ]);
  // his search did not shrink the index: alice still finds all three
  expect((await run(alice, SearchWiki, { query: "plan" })).results).toHaveLength(3);
  // what alice saved is hers: bob neither lists it nor reads it
  const answer = await run(alice, Ask, { question: "secret plan" });
  expect(answer.text).toContain("Secret plan");
  const saved = await run(alice, SaveAnswer, { answer });
  expect((await run(alice, ListSnapshots)).snapshots).toHaveLength(1);
  expect((await run(bob, ListSnapshots)).snapshots).toEqual([]);
  await expect(run(bob, GetSnapshot, { id: saved.id })).rejects.toThrow(/no snapshot/i);
  // the server part answers it as data, which crosses RPC: the declared error, with its data
  const refused = await run(bob, GetSnapshot, { id: saved.id }).catch((e: unknown) => e);
  expect(isFail(refused, GetSnapshot, "no-snapshot")).toBe(true);
  expect(refused).toMatchObject({ code: "no-snapshot", data: { id: saved.id } });
  // carol, an editor, may delete her own only
  const carol = "carol";
  await call(alice, "share", "carol", "editor");
  await expect(run(carol, DeleteSnapshot, { id: saved.id, confirm: false })).rejects.toThrow(
    /no snapshot/i,
  );
  // her own answer, saved before a rule hid what it cites, no longer shows that part
  await run(alice, WriteFile, {
    uri: "resource://notes/guide/later.md",
    text: "# Later\nLater plan.",
  });
  const hers = await run(carol, Ask, { question: "later plan" });
  expect(hers.citations[0].uri).toBe("resource://notes/guide/later.md");
  const kept = await run(carol, SaveAnswer, { answer: hers });
  expect((await run(carol, GetSnapshot, { id: kept.id })).answers).toHaveLength(1);
  await call(alice, "setRules", [
    { path: "resource://notes/guide/private", mode: "hidden", role: "viewer" },
    { path: "resource://notes/secret", mode: "hidden", role: "viewer" },
    { path: "resource://notes/guide/later.md", mode: "hidden", role: "editor" },
  ]);
  expect((await run(carol, GetSnapshot, { id: kept.id })).answers).toEqual([]);
});

test("the wiki viewer's wikis follow the files: a new wiki marks it stale, read again as its member (#347)", async () => {
  const { app, run } = await wikiRuntime();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowWiki);
  await tab.until(() => tab.model(surfaceId)?.labels);
  const before = tab.model(surfaceId).stale;
  await run(WriteFile, { uri: "resource://notes/travel/rome.md", text: "# Rome\nThe forum." });
  await tab.until(() => tab.model(surfaceId).stale !== before);
  await tab.act(surfaceId, "wikis");
  await tab.until(() => tab.model(surfaceId).wikis.length === 3);
  expect(tab.model(surfaceId).wikis.map((w: Json) => w.id)).toContain("notes/travel");
  // reading the wikis again (or any other action) does not mark the view stale again: no loop
  const after = tab.model(surfaceId).stale;
  await tab.act(surfaceId, "wikis");
  await tab.act(surfaceId, "reindex");
  await new Promise((r) => setTimeout(r, 200));
  expect(tab.model(surfaceId).stale).toBe(after);
});

test("the wiki viewer asks, shows the answer's citations and their sections, saves, and opens a source", async () => {
  const { app, run } = await wikiRuntime();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowWiki);
  expect(surfaceId).toBe(wikiView("test")); // the member's own viewer
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(tab.model(surfaceId).wikis.map((w: Json) => w.id)).toEqual([
    "notes/guide",
    "notes/recipes",
  ]);
  await tab.act(surfaceId, "ask", { question: "vector index", wiki: "notes/guide" });
  await tab.until(() => tab.model(surfaceId).answer?.citations?.length > 0);
  const answer = tab.model(surfaceId).answer;
  expect(answer.citations[0].cite).toBe("[[/setup.md#vector-index]]");
  // a citation shows its section
  await tab.act(surfaceId, "cite", { cite: answer.citations[0].cite });
  await tab.until(() => tab.model(surfaceId).source?.title === "Vector index");
  expect(tab.model(surfaceId).source).toMatchObject({
    uri: "resource://notes/guide/setup.md",
    startLine: 4,
  });
  expect(tab.model(surfaceId).source.text).toContain("persists embeddings");
  // saved: the list shows it, and it opens
  await tab.act(surfaceId, "save");
  await tab.until(() => tab.model(surfaceId).snapshots?.length === 1);
  await tab.act(surfaceId, "open-snapshot", { id: tab.model(surfaceId).snapshots[0].id });
  await tab.until(() => tab.model(surfaceId).snapshot?.answers?.length === 1);
  // the source opens in its editor
  await run(ShowWorkbench);
  await tab.act(surfaceId, "open-source", { uri: "resource://notes/guide/setup.md" });
  await tab.until(
    () => tab.model(dialogsView("test"))?.focus?.id === "editor:resource://notes/guide/setup.md",
  );
  // a failure shows why
  await tab.act(surfaceId, "ask", { question: " " });
  await tab.until(() => /nothing/i.test(tab.model(surfaceId).status ?? ""));
  app.sleep();
});

test("a saved answer is found by its question and opened; deleted, it comes back by Undo", async () => {
  const { app, run } = await wikiRuntime();
  const tab = new Subscriber("tab", await app.connect());
  const { id } = await run(SaveAnswer, { answer: await run(Ask, { question: "vector index" }) });
  const { found } = await run(FindThings, { query: "VECTOR", without: ["system.files/files"] });
  expect(found).toMatchObject([{ title: "vector index", kind: "Saved answer" }]);
  const { surfaceId } = await run({ id: found[0].command }, found[0].args);
  await tab.until(() => tab.model(surfaceId)?.snapshot?.id === id);
  await run(ShowWorkbench);
  await run(DeleteSnapshot, { id, confirm: false });
  expect((await run(ListSnapshots)).snapshots).toEqual([]);
  const notice = () => tab.model(dialogsView("test"))?.notifications?.[0] as Json;
  await tab.until(() => notice());
  expect(notice().message).toBe("Saved answer deleted: vector index");
  const [{ command, args }] = notice().actions;
  await tab.act(dialogsView("test"), "run", { command, args });
  await expect
    .poll(async () => (await run(ListSnapshots)).snapshots)
    .toMatchObject([{ id, title: "vector index" }]);
  await expect(run(RestoreSnapshot, { id })).rejects.toMatchObject({ code: "no-snapshot" });
  await expect(run(ShowWiki, { snapshot: "a99" })).rejects.toMatchObject({ code: "no-snapshot" });
});

test("a viewer asks and reads sections in their own view, and does nothing else there", async () => {
  const app = await testApplication(fragments(), { owner: "alice" });
  const guide = "resource://notes/guide";
  await app.run(WriteFile, { uri: `${guide}/open.md`, text: "# Plan\nOpen zephyr." });
  await app.run(WriteFile, { uri: `${guide}/private/plan.md`, text: "# Plan\nSecret zephyr." });
  await app.call("share", "bob", "viewer");
  await app.call("setRules", [{ path: `${guide}/private`, mode: "hidden", role: "viewer" }]);

  const bob = new Subscriber("bob", await app.connect("bob"));
  const { surfaceId } = await app.runAs("bob", ShowWiki);
  await bob.until(() => bob.model(surfaceId)?.labels);
  expect(bob.model(surfaceId).reader).toBe(true);
  await bob.act(surfaceId, "ask", { question: "zephyr" });
  await bob.until(() => bob.model(surfaceId).answer?.citations?.length > 0);
  const { citations } = bob.model(surfaceId).answer;
  expect(citations.map((c: Json) => c.uri)).toEqual([`${guide}/open.md`]);
  await bob.act(surfaceId, "cite", { cite: citations[0].cite });
  await bob.until(() => bob.model(surfaceId).source?.text?.includes("Open zephyr"));
  expect(JSON.stringify(bob.model(surfaceId))).not.toMatch(/Secret|private/);
  for (const [action, input] of [
    ["save", {}],
    ["delete-snapshot", { id: "x" }],
    ["open-source", { uri: `${guide}/open.md` }],
    ["reindex", {}],
  ] as const)
    expect(await bob.act(surfaceId, action, input), action).toMatchObject({ ok: false });

  // an editor now: the next question says so
  await app.call("share", "bob", "editor");
  const again = new Subscriber("bob", await app.connect("bob"));
  await again.until(() => again.model(surfaceId)?.labels);
  await again.act(surfaceId, "ask", { question: "zephyr" });
  await again.until(() => again.model(surfaceId).reader === false);
  app.sleep();
});

test("the documents that could not be read are counted, listed with why, and said in an answer", async () => {
  // a reader of PDF whose files say what is wrong with them
  const pdf = defineFragment({
    id: "test.pdf",
    contributes: [
      provide(MarkdownAdapter, {
        level: "resource",
        extensions: [".pdf"],
        create: (resource) => ({
          async document() {
            const name = resource.path.split("/").pop() ?? "";
            if (name.startsWith("scan")) throw new Unreadable("no-text");
            if (name.startsWith("locked")) throw new Unreadable("protected");
            return textDocument(name, "The warranty lasts seven years.");
          },
        }),
      }),
    ],
  });
  const app = await testApplication([...fragments(), pdf], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  const guide = "resource://notes/guide";
  for (const name of ["good.pdf", "scan.pdf", "private/locked.pdf", "photo.png"])
    await run(WriteFile, { uri: `${guide}/${name}`, text: "x" });
  await run(WriteFile, { uri: "resource://notes/other/a.md", text: "# Other" });

  // the view, opened before anything was read, shows the count with the answer
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowWiki);
  await tab.until(() => tab.model(surfaceId)?.labels);
  // which step it is at, while it searches
  const searching = tab.until(() => tab.model(surfaceId).step === "Searching the wikis…");
  await tab.act(surfaceId, "ask", { question: "warranty" });
  await searching;
  await tab.until(() => tab.model(surfaceId).answer?.unread === 2);
  expect(tab.model(surfaceId).step).toBe("");
  expect(tab.model(surfaceId).wikis[0].unread).toBe(2);
  // the names of those files are not in it
  expect(JSON.stringify(tab.model(surfaceId))).not.toContain("locked.pdf");

  const answer = await run(Ask, { question: "warranty" });
  expect(answer.citations[0].uri).toBe(`${guide}/good.pdf`);
  expect(answer.unread).toBe(2);
  // a picture is no document of a wiki; a wiki where all was read has none
  const { wikis } = await run(ListWikis);
  expect(wikis.map((w: Json) => [w.title, w.documents, w.unread])).toEqual([
    ["guide", 1, 2],
    ["other", 1, 0],
  ]);
  expect(await run(Ask, { question: "warranty", wiki: "notes/other" })).not.toHaveProperty(
    "unread",
  );
  expect((await run(Unread, { folders: [guide], extensions: WIKI_EXTENSIONS })).indexes).toEqual([
    {
      project: "resource://notes",
      folder: guide,
      files: [
        { path: "guide/private/locked.pdf", reason: "protected" },
        { path: "guide/scan.pdf", reason: "scanned" },
      ],
      total: 2,
      partial: false,
    },
  ]);
}, 60_000);
