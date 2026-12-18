// The wiki fragment in the chat application (statewalker/statewalker-platform#313; sandclaw's
// wiki.core and wiki-viewer): every top-level folder of a project is a wiki, which indexes itself
// (its Markdown and text files' sections, incrementally) whenever it is searched; its search is
// an agent tool, and an agent plugin points every session at it.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { localHost } from "@statewalker/core.host.node";
import { Send } from "@statewalker/fragment.assistant/api";
import { NewSession, SendMessage } from "@statewalker/fragment.chat/api";
import {
  Ask,
  DeleteSnapshot,
  GetSnapshot,
  ListSnapshots,
  ListWikis,
  Reindex,
  SaveAnswer,
  SearchWiki,
  ShowWiki,
  wikiView,
} from "@statewalker/fragment.wiki/api";
import { Delete, WriteFile } from "@statewalker/system.files/api";
import { SetSetting, ShowWorkbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const RT = "test/wiki";

async function wikiRuntime() {
  const h = localHost(catalog);
  const run = (command: { id: string }, args: object = {}) =>
    h.api("runtime", RT, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "test",
    application: "org.statewalker.app.chat",
  });
  await run(WriteFile, {
    uri: "resource://notes/guide/setup.md",
    text: "# Install\nRun the installer, then restart.\n\n# Vector index\nThe vector index persists embeddings to disk.\n",
  });
  await run(WriteFile, {
    uri: "resource://notes/guide/faq/sky.txt",
    text: "Why is the sky blue?\n\nBecause of Rayleigh scattering.",
  });
  await run(WriteFile, { uri: "resource://notes/guide/.project/secret.md", text: "# Rayleigh" });
  await run(WriteFile, { uri: "resource://notes/guide/photo.pdf", text: "Rayleigh" });
  await run(WriteFile, {
    uri: "resource://notes/recipes/bread.md",
    text: "# Bread\nFlour, water.",
  });
  await run(WriteFile, { uri: "resource://notes/top.md", text: "# Rayleigh at the top" });
  return { h, run };
}

test("every top-level folder of a project is a wiki; dot folders and files at the top are not", async () => {
  const { run } = await wikiRuntime();
  const { wikis } = await run(ListWikis);
  expect(wikis.map((w: Json) => w.id)).toEqual(["notes/guide", "notes/recipes"]);
  expect(wikis[0]).toMatchObject({ uri: "resource://notes/guide", title: "guide" });
});

test("a search indexes the wiki first: sections of its Markdown and text files, cited", async () => {
  const { run } = await wikiRuntime();
  const { results } = await run(SearchWiki, { query: "vector index", wiki: "notes/guide" });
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
  const { h, run } = await wikiRuntime();
  // the writes started the wiki's background job too: either added them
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
  h.sleep(); // the index is kept in the fragment's instance
  const { results } = await run(SearchWiki, { query: "package manager" });
  expect(results[0]).toMatchObject({ path: "setup.md", section: "install" });
  expect((await run(SearchWiki, { query: "vector" })).results).toEqual([]);
  expect((await run(SearchWiki, { query: "rayleigh" })).results).toEqual([]);
  const { wikis } = await run(ListWikis);
  expect(wikis.find((w: Json) => w.id === "notes/guide")).toMatchObject({ documents: 1 });
});

test("search is an agent's and MCP's read; the agent is told to use it", async () => {
  const { h, run } = await wikiRuntime();
  const tools = ((await h.api("runtime", RT, "tools")) as { name: string }[]).map((t) => t.name);
  expect(tools).toEqual(
    expect.arrayContaining(["org_statewalker_wiki__search", "org_statewalker_wiki__wikis"]),
  );
  expect(tools).not.toContain("org_statewalker_wiki__reindex");
  // a chat session's agent calls it (a read: the policy allows it)
  const { id } = await run(NewSession);
  const { events } = await run(SendMessage, {
    id,
    text: 'call org.statewalker.wiki/search {"query":"rayleigh"}',
  });
  expect(events.at(-1).text).toContain("[[/faq/sky.txt#p");
  // the plugin's instructions join every session
  expect((await run(Send, { text: "plugins" })).events.at(-1).text).toContain(
    "org.statewalker.wiki",
  );
});

test("a search answers only what the caller may read: hidden documents and wikis are not there", async () => {
  const h = localHost(catalog, { debug: true });
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  const call = async (token: string, method: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: "alice/chat", args }),
      }),
    );
    const json = (await res.json()) as Json;
    if (res.status !== 200) throw new Error(`${res.status} ${JSON.stringify(json)}`);
    return json.value ?? json;
  };
  const run = (token: string, command: { id: string }, args: object = {}) =>
    call(token, "run", command.id, args);
  await call(alice, "create", {
    id: "alice/chat",
    owner: "alice",
    application: "org.statewalker.app.chat",
  });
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
  // his search did not shrink the index: alice still finds all three
  expect((await run(alice, SearchWiki, { query: "plan" })).results).toHaveLength(3);
  // what alice saved is hers: bob neither lists it nor reads it
  const answer = await run(alice, Ask, { question: "secret plan" });
  expect(answer.text).toContain("Secret plan");
  const saved = await run(alice, SaveAnswer, { answer });
  expect((await run(alice, ListSnapshots)).snapshots).toHaveLength(1);
  expect((await run(bob, ListSnapshots)).snapshots).toEqual([]);
  await expect(run(bob, GetSnapshot, { id: saved.id })).rejects.toThrow(/no snapshot/i);
  // carol, an editor, may delete her own only
  const carol = await h.login("carol");
  await call(alice, "share", "carol", "editor");
  await expect(run(carol, DeleteSnapshot, { id: saved.id })).rejects.toThrow(/no snapshot/i);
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

test("the wiki viewer asks, shows the answer's citations and their sections, saves, and opens a source", async () => {
  const { h, run } = await wikiRuntime();
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId } = await run(ShowWiki);
  expect(surfaceId).toBe(wikiView(""));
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
    () => tab.model("workbench")?.focus?.id === "editor:resource://notes/guide/setup.md",
  );
  // a failure shows why
  await tab.act(surfaceId, "ask", { question: " " });
  await tab.until(() => /nothing/i.test(tab.model(surfaceId).status ?? ""));
  h.sleep();
});

test("the wiki speaks the interface language: its one multi-locale sidecar (org.statewalker.wiki.l10n)", async () => {
  const { h, run } = await wikiRuntime();
  await run(SetSetting, { key: "system.l10n/locale", value: "de" });
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId } = await run(ShowWiki);
  await tab.until(() => tab.model(surfaceId)?.labels?.ask === "Fragen");
  expect(tab.model(surfaceId).labels.sources).toBe("Quellen");
  expect((await run(Ask, { question: "kubernetes" })).text).toBe(
    "Nichts in den Wikis passt zu dieser Frage.",
  );
  h.sleep();
});
