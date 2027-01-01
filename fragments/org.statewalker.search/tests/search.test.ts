// The search fragment on its test application (statewalker/statewalker-root#862), through its
// commands as every caller runs them: one index per project, fed by the change stream, kept in the
// instance across the runtime's sleep, and filtered per caller, agents included.

import { testHost } from "@statewalker/core.host.node/testing";
import {
  Delete,
  MoveTo,
  ReadFile,
  RestoreFromTrash,
  WriteFile,
} from "@statewalker/system.files/api";
import { expect, test, vi } from "vitest";
import { FindCommands, GetBlock, ID, Reindex, Search, Status, Unread } from "../src/api.js";
import { type Json, RT, start } from "./app.js";

async function seeded() {
  const app = await start();
  const write = (uri: string, text: string) => app.ok(app.alice, WriteFile, { uri, text });
  await write(
    "resource://notes/guide/setup.md",
    "# Install\nRun the installer, then restart.\n\n# Vector index\nThe vector index persists embeddings to disk.\n",
  );
  await write(
    "resource://notes/guide/faq/sky.txt",
    "Why is the sky blue?\n\nBecause of Rayleigh scattering.",
  );
  await write("resource://notes/src/main.ts", "export function rayleighScatter() { return 42; }\n");
  await write("resource://notes/.hidden/secret.md", "# Rayleigh in a dot folder");
  await write("resource://notes/photo.png", "Rayleigh");
  // a project inside the mount: a folder with `.project/manifest.json`
  await write("resource://notes/site/.project/manifest.json", JSON.stringify({ name: "site" }));
  await write("resource://notes/site/index.md", "# Home\nRayleigh scattering on the home page.");
  return { ...app, write };
}

const uris = (results: Json[]) => results.map((r) => r.uri).sort();

test("a search finds the blocks of the projects' text files, with their lines and snippets", async () => {
  const { ok, alice } = await seeded();
  const { results } = await ok(alice, Search, { query: "vector index" });
  expect(results[0]).toMatchObject({
    uri: "resource://notes/guide/setup.md",
    project: "resource://notes",
    path: "guide/setup.md",
    key: "vector-index",
    title: "Vector index",
    startLine: 4,
    endLine: 6,
  });
  expect(results[0].snippet).toContain("persists embeddings");
  expect(results[0].text).toBeUndefined();
  // text files, code among them; nothing in dot folders, nothing that is not text
  const rayleigh = await ok(alice, Search, { query: "rayleigh" });
  expect(uris(rayleigh.results)).toEqual([
    "resource://notes/guide/faq/sky.txt",
    "resource://notes/site/index.md",
  ]);
  const code = await ok(alice, Search, { query: "rayleighScatter" });
  expect(uris(code.results)).toEqual(["resource://notes/src/main.ts"]);
  // under a folder, by extension, with the text
  const under = await ok(alice, Search, { query: "rayleigh", under: "resource://notes/guide" });
  expect(uris(under.results)).toEqual(["resource://notes/guide/faq/sky.txt"]);
  const md = await ok(alice, Search, { query: "rayleigh", extensions: ["md"] });
  expect(uris(md.results)).toEqual(["resource://notes/site/index.md"]);
  const withText = await ok(alice, Search, { query: "restart", text: true });
  expect(withText.results[0].text).toBe("Run the installer, then restart.");
  expect((await ok(alice, Search, { query: "kubernetes" })).results).toEqual([]);
});

test("one index per project: a project's files are in its own index, not its mount's", async () => {
  const { ok, alice } = await seeded();
  await ok(alice, Search, { query: "anything" });
  const { indexes } = await ok(alice, Status, {});
  expect(indexes.map((i: Json) => [i.project, i.documents])).toEqual([
    ["resource://notes", 3],
    ["resource://notes/site", 1],
  ]);
  const site = await ok(alice, Search, { query: "rayleigh", under: "resource://notes/site" });
  expect(site.results.map((r: Json) => [r.project, r.path])).toEqual([
    ["resource://notes/site", "index.md"],
  ]);
});

test("after a sleep, files added, changed and removed are indexed with nobody searching", async () => {
  const { h, ok, alice, write } = await seeded();
  const index = async (project: string) =>
    (await ok(alice, Status, {})).indexes.find((i: Json) => i.project === project);
  await ok(alice, Search, { query: "rayleigh" });
  expect(await index("resource://notes")).toMatchObject({ documents: 3 });
  h.sleep();
  await write("resource://notes/new.md", "# New\n\n## Two\nMore.\n\n## Three\nAnd more.");
  await write("resource://notes/guide/setup.md", "# Changed\nOne block now.");
  await ok(alice, Delete, { uri: "resource://notes/src/main.ts", confirm: false });
  await vi.waitFor(
    async () => expect(await index("resource://notes")).toMatchObject({ documents: 3, blocks: 5 }),
    5000,
  );
});

test("what is in the trash is not found, and is again once it is back", async () => {
  const { h, ok, alice } = await seeded();
  const found = async () =>
    (await ok(alice, Search, { query: "vector index" })).results.map((r: Json) => r.path);
  const index = async () =>
    (await ok(alice, Status, {})).indexes.find((i: Json) => i.project === "resource://notes");
  expect(await found()).toContain("guide/setup.md");
  const { documents } = await index();
  const { trashed } = await ok(alice, Delete, { uri: "resource://notes/guide", confirm: false });
  expect(await found()).not.toContain("guide/setup.md");
  // read whole again, the storage has nothing of the trash
  await ok(alice, Reindex, {});
  expect(await found()).toEqual([]);
  h.sleep();
  await ok(alice, RestoreFromTrash, { refs: trashed });
  await vi.waitFor(async () => expect(await found()).toContain("guide/setup.md"), 5000);
  expect(await index()).toMatchObject({ documents });
});

test("a project removed and put back is followed again with nobody searching", async () => {
  const { ok, alice, write } = await seeded();
  const uri = "resource://notes/site";
  const documents = async () =>
    (await ok(alice, Status, {})).indexes.find((i: Json) => i.project === uri)?.documents;
  await ok(alice, Search, { query: "rayleigh" });
  const before = await documents();
  expect(before).toBeGreaterThan(0);
  const manifest = `${uri}/.project/manifest.json`;
  await ok(alice, Delete, { uri: manifest, confirm: false });
  await vi.waitFor(async () => expect(await documents()).toBeUndefined(), 5000);
  await write(manifest, JSON.stringify({ name: "Site" }));
  await vi.waitFor(async () => expect(await documents()).toBeDefined(), 5000);
  await write(`${uri}/new.md`, "# New\nText.");
  await vi.waitFor(async () => expect(await documents()).toBe(before + 1), 5000);
});

test("a project nobody searched yet is not read for a change", async () => {
  const { ok, alice, h, write } = await seeded();
  h.sleep();
  await write("resource://notes/new.md", "# New");
  await new Promise((r) => setTimeout(r, 300));
  const { indexes } = await ok(alice, Status, {});
  expect(indexes.map((i: Json) => i.documents)).toEqual([0, 0]);
});

test("the indexes follow the change stream and are kept across the runtime's sleep", async () => {
  const { h, ok, alice, write } = await seeded();
  const first = await ok(alice, Reindex, {});
  expect(first.indexes[0]).toMatchObject({ project: "resource://notes", added: 3 });
  expect((await ok(alice, Reindex, {})).indexes[0]).toMatchObject({
    added: 0,
    updated: 0,
    removed: 0,
  });
  const before = (await ok(alice, Status, {})).indexes[0].indexed;
  // written, deleted and moved inside the runtime: the stream reports it, no scan is needed
  await write("resource://notes/guide/setup.md", "# Install\nUse the package manager.\n");
  await ok(alice, Delete, { uri: "resource://notes/guide/faq/sky.txt", confirm: false });
  await ok(alice, MoveTo, {
    from: ["resource://notes/src"],
    to: "resource://notes/guide",
    onClash: "skip",
  });
  expect((await ok(alice, Search, { query: "package manager" })).results[0]).toMatchObject({
    path: "guide/setup.md",
    key: "install",
  });
  expect((await ok(alice, Search, { query: "vector" })).results).toEqual([]);
  expect(uris((await ok(alice, Search, { query: "rayleigh" })).results)).toEqual([
    "resource://notes/site/index.md",
  ]);
  expect(uris((await ok(alice, Search, { query: "rayleighScatter" })).results)).toEqual([
    "resource://notes/guide/src/main.ts",
  ]);
  expect((await ok(alice, Status, {})).indexes[0].indexed).toBe(before);
  // the index is in the instance's storage: after a sleep it answers, and is only compared
  h.sleep();
  expect((await ok(alice, Status, {})).indexes[0]).toMatchObject({ documents: 2 });
  expect((await ok(alice, Reindex, {})).indexes[0]).toMatchObject({
    added: 0,
    updated: 0,
    removed: 0,
  });
});

test("a search never answers what the caller may not see: viewers, hidden folders, agents", async () => {
  const { ok, run, owner, alice, bob, agent, write } = await seeded();
  await write("resource://notes/guide/private/plan.md", "# Plan\nSecret plan.");
  await write("resource://notes/guide/open.md", "# Plan\nOpen plan.");
  await write("resource://notes/secret/plan.md", "# Plan\nHidden plan.");
  await write("resource://notes/guide/agents-not.md", "# Plan\nNot for agents.");
  await owner("setRules", [
    { path: "resource://notes/guide/private", mode: "hidden", role: "viewer" },
    { path: "resource://notes/secret", mode: "hidden", role: "viewer" },
    { path: "resource://notes/guide/agents-not.md", mode: "hidden", agent: true },
  ]);
  const plans = (r: Json) => uris(r.results);
  expect(plans(await ok(alice, Search, { query: "plan" }))).toEqual([
    "resource://notes/guide/agents-not.md",
    "resource://notes/guide/open.md",
    "resource://notes/guide/private/plan.md",
    "resource://notes/secret/plan.md",
  ]);
  // bob, a viewer, gets only what he may read, even with a limit the hidden ones would fill
  expect(plans(await ok(bob, Search, { query: "plan" }))).toEqual([
    "resource://notes/guide/agents-not.md",
    "resource://notes/guide/open.md",
  ]);
  expect(plans(await ok(bob, Search, { query: "secret hidden plan", limit: 1 }))).toHaveLength(1);
  expect((await ok(bob, Search, { query: "secret hidden" })).results).toEqual([]);
  // a folder hidden from him is nothing to search at
  const hidden = await run(bob, Search, { query: "plan", under: "resource://notes/secret" });
  expect(hidden.status).not.toBe(200);
  expect(hidden.value).toBeUndefined();
  expect(
    (await run(bob, GetBlock, { uri: "resource://notes/secret/plan.md" })).value?.block,
  ).toBeUndefined();
  expect(
    (await run(bob, GetBlock, { uri: "resource://notes/guide/open.md" })).value?.block,
  ).toMatchObject({ title: "Plan" });
  // alice's agent never gets more than alice, and not what a rule hides from agents
  const notForAgents = { uri: "resource://notes/guide/agents-not.md" };
  expect((await run(alice, GetBlock, notForAgents)).value?.block).toMatchObject({ title: "Plan" });
  expect((await run(agent, GetBlock, notForAgents)).value?.block).toBeUndefined();
  expect(plans(await ok(agent, Search, { query: "plan" }))).toEqual([
    "resource://notes/guide/open.md",
    "resource://notes/guide/private/plan.md",
    "resource://notes/secret/plan.md",
  ]);
  // bob's search did not shrink the index
  expect(plans(await ok(alice, Search, { query: "plan" }))).toHaveLength(4);
  // a block's text, as its caller may read it
  const block = await ok(alice, GetBlock, {
    uri: "resource://notes/guide/setup.md",
    key: "vector-index",
  });
  expect(block.block).toMatchObject({ title: "Vector index", startLine: 4 });
  expect(block.block.text).toContain("persists embeddings");
});

test("a caller who sees a folder and not the project around it searches that folder", async () => {
  const { ok, run, owner, alice, bob, write } = await seeded();
  await write("resource://notes/public/plan.md", "# Plan\nThe open plan.");
  await write("resource://notes/public/blob.txt", "a\0b");
  await write("resource://notes/closed.txt", "a\0b");
  await ok(alice, Reindex, {});
  await owner("setRules", [
    { path: "resource://notes", mode: "hidden", role: "viewer" },
    { path: "resource://notes/public", mode: "read", role: "viewer" },
  ]);
  const under = "resource://notes/public";
  expect((await ok(bob, Search, { query: "plan", under, text: true })).results).toMatchObject([
    { uri: `${under}/plan.md`, text: expect.stringContaining("The open plan.") },
  ]);
  expect((await ok(bob, GetBlock, { uri: `${under}/plan.md` })).block).toMatchObject({
    title: "Plan",
  });
  expect((await ok(bob, Unread, { under })).indexes).toMatchObject([
    { files: [{ path: "public/blob.txt", reason: "kind" }], total: 1 },
  ]);
  // everything around it stays closed
  expect((await run(bob, Search, { query: "plan", under: "resource://notes" })).status).not.toBe(
    200,
  );
  expect((await run(bob, GetBlock, { uri: "resource://notes/guide/setup.md" })).value?.block).toBe(
    undefined,
  );
});

test("names an address reads otherwise: found and opened by their address, hidden by their rule", async () => {
  const { ok, run, owner, alice, bob, write } = await seeded();
  const uri = "resource://notes/plan%231/50%25%3F.md";
  await write(uri, "# Plan\nThe plan of number one.");
  await write("resource://notes/plan%232/x.md", "# Plan\nThe plan of number two.");
  await owner("setRules", [{ path: "resource://notes/plan%232", mode: "hidden", role: "viewer" }]);
  const of = (r: Json) => uris(r.results);
  expect(of(await ok(alice, Search, { query: "number" }))).toEqual([
    uri,
    "resource://notes/plan%232/x.md",
  ]);
  expect(of(await ok(bob, Search, { query: "number" }))).toEqual([uri]);
  expect(
    of(await ok(bob, Search, { query: "number", under: "resource://notes/plan%231" })),
  ).toEqual([uri]);
  expect((await ok(bob, GetBlock, { uri })).block).toMatchObject({ uri, title: "Plan" });
  const closed = await run(bob, GetBlock, { uri: "resource://notes/plan%232/x.md" });
  expect(closed.value?.block).toBeUndefined();
  expect((await ok(bob, Status)).indexes[0].documents).toBe(
    (await ok(alice, Status)).indexes[0].documents - 1,
  );
});

test("an empty query is refused by the search's input", async () => {
  const { run, alice } = await seeded();
  const refused = await run(alice, Search, { query: "  " });
  expect(refused.code).toBe("invalid-input");
  expect(refused.error).toMatch(/query: Words or a question/);
  expect((await run(alice, Search, { query: "plan", limit: 0 })).code).toBe("invalid-input");
});

test("a folder no index holds is the declared error nothing-there; a hidden one is the runtime's refusal", async () => {
  const { run, owner, alice, bob, write } = await seeded();
  for (const under of ["elsewhere", "resource://nowhere/at/all"]) {
    const refused = await run(alice, Search, { query: "plan", under });
    expect(refused).toMatchObject({
      status: 422,
      code: "nothing-there",
      data: {},
      error: "Nothing to search there",
    });
    expect((await run(alice, Status, { under })).code).toBe("nothing-there");
    expect((await run(alice, Reindex, { under })).code).toBe("nothing-there");
  }
  // a folder hidden from bob never reaches the command: the runtime refuses the URI it names
  await write("resource://notes/secret/plan.md", "# Plan\nHidden plan.");
  await owner("setRules", [{ path: "resource://notes/secret", mode: "hidden", role: "viewer" }]);
  const hidden = await run(bob, Search, { query: "plan", under: "resource://notes/secret" });
  expect(hidden.status).toBe(404);
  expect(hidden.value).toBeUndefined();
});

test("agents bring the indexes up to date, but never read every file again; a reindex counts only what its caller sees", async () => {
  const { ok, run, owner, alice, bob, agent, write } = await seeded();
  await write("resource://notes/secret/plan.md", "# Plan\nHidden plan.");
  await owner("setRules", [{ path: "resource://notes/secret", mode: "hidden", role: "viewer" }]);
  // an agent's token: not all the files again, whatever it names
  const refused = await run(agent, Reindex, { force: true });
  expect(refused.status).toBe(403);
  expect(refused.value).toBeUndefined();
  expect((await run(agent, Reindex, { under: "resource://notes/guide", force: true })).status).toBe(
    403,
  );
  // a tool for each command about the indexes and their search
  const tools = ((await owner("tools")) as { name: string }[]).map((t) => t.name);
  for (const name of ["search", "status", "unread", "reindex", "block"])
    expect(tools.some((t) => t.includes("search") && t.endsWith(name))).toBe(true);
  // bob, a viewer, indexes; what he is told counts nothing hidden from him
  const mine = await ok(bob, Reindex, {});
  expect(mine.indexes[0]).toMatchObject({ project: "resource://notes", documents: 3, added: 3 });
  expect((await ok(bob, Status, {})).indexes[0]).toMatchObject({ documents: 3 });
  // a person's own token is not an agent's, whatever client holds it
  expect((await run(bob, Reindex, { under: "resource://notes/guide", force: true })).status).toBe(
    200,
  );
  // an agent refreshes what changed, told no more than its user
  await write("resource://notes/more.md", "# More");
  expect((await ok(agent, Reindex, {})).indexes[0].documents).toBeGreaterThan(0);
  await ok(alice, Delete, { uri: "resource://notes/more.md", confirm: false });
  await ok(alice, Reindex, {});
  // the index holds the hidden file all the same: alice counts it
  expect((await ok(alice, Status, {})).indexes[0]).toMatchObject({ documents: 4 });
  // a hidden folder is nothing to index for him
  expect((await run(bob, Reindex, { under: "resource://notes/secret" })).status).not.toBe(200);
});

test("a reindex that is not waited for answers at once, and the index follows", async () => {
  const { ok, run, alice, bob, agent, owner, write } = await seeded();
  await write("resource://notes/secret/plan.md", "# Plan\nHidden plan.");
  await owner("setRules", [{ path: "resource://notes/secret", mode: "hidden", role: "viewer" }]);
  expect(await ok(agent, Reindex, { wait: false })).toEqual({
    indexes: [],
    started: ["resource://notes", "resource://notes/site"],
  });
  await expect
    .poll(async () => (await ok(alice, Status, {})).indexes[0]?.documents, { timeout: 10_000 })
    .toBe(4);
  // a hidden folder is nothing to him, waited for or not
  const hidden = { under: "resource://notes/secret", wait: false };
  expect((await run(bob, Reindex, hidden)).status).not.toBe(200);
});

test("the commands about indexes and searches are found by their tags", async () => {
  const { ok, agent } = await seeded();
  const under = async (tag: string) =>
    (await ok(agent, FindCommands, { tags: [tag], limit: 50 })).commands
      .map((c: Json) => c.id.split("/")[1])
      .sort();
  expect(await under("indexes")).toEqual([
    "create-index",
    "reindex",
    "remove-index",
    "show-indexes",
    "status",
    "unread",
    "update-index",
  ]);
  expect(await under("indexes.inspect")).toEqual(["show-indexes", "status", "unread"]);
  expect(await under("search")).toEqual(["block", "find-similar", "search", "search-pattern"]);
  expect(await under("search.files.pattern")).toEqual(["search-pattern"]);
});

test("snippets pass the reply's redaction: a caller reads in them only what they may read", async () => {
  const { ok, owner, bob, write } = await seeded();
  await write("resource://notes/secret/plan.md", "# Plan\nThe launch code is swordfish.");
  await write(
    "resource://notes/guide/launch.md",
    "# Launch\nThe launch is described in resource://notes/secret/plan.md and nowhere else.",
  );
  await owner("setRules", [{ path: "resource://notes/secret", mode: "hidden", role: "viewer" }]);
  const reply = await ok(bob, Search, { query: "launch swordfish", text: true });
  expect(uris(reply.results)).toEqual(["resource://notes/guide/launch.md"]);
  // the hidden document's text is nowhere in the reply
  expect(JSON.stringify(reply)).not.toContain("swordfish");
  // a snippet and a text are the visible document's own words, as bob reads it
  const read = await ok(bob, ReadFile, { uri: "resource://notes/guide/launch.md" });
  const words = (s: string) => s.replace(/[…\s]+/g, " ").trim();
  for (const hit of reply.results) {
    expect(words(read.text)).toContain(words(hit.snippet).replace(/^Launch /, ""));
    expect(read.text).toContain(hit.text);
  }
  // the block's text is the reply's too: as bob reads it
  const block = await ok(bob, GetBlock, { uri: "resource://notes/guide/launch.md" });
  expect(read.text).toContain(block.block.text);
});

test("the index's tables are the search instance's own, beside its kv and never colliding with it", async ({
  skip,
}) => {
  skip(
    testHost === "archive",
    "an installed server part's tables are its facet's: `dump` does not show them",
  );
  const { h, ok, alice } = await seeded();
  await ok(alice, Search, { query: "rayleigh" });
  const dump = (await h.api("fragment", `${RT}/org.statewalker.search`, "dump")) as Record<
    string,
    unknown[]
  >;
  const tables = Object.keys(dump);
  expect(tables).toContain("kv");
  // indexer-sqlite's tables: its manifest, and each index's prefixed `idx_` (indexes `i<n>`, and `c<n>` of the commands)
  expect(
    tables.filter((t) => t !== "kv" && t !== "__indexer_manifest" && !/^idx_[ic]/.test(t)),
  ).toEqual([]);
  expect(tables.some((t) => t.endsWith("_text_fts"))).toBe(true);
  // the kv works beside them: the files are listed there, without their texts
  const kv = dump.kv as unknown[][];
  expect(kv.some((row) => String(row[0]).startsWith("file/"))).toBe(true);
  expect(JSON.stringify(kv)).not.toContain("Rayleigh scattering");
  // another fragment's instance holds none of them
  const files = (await h.api("fragment", `${RT}/system.files`, "dump")) as Record<string, unknown>;
  expect(Object.keys(files).filter((t) => t.startsWith("idx_") || t.startsWith("__"))).toEqual([]);
});

test("the files a search does not read, with why, as each caller sees them", async () => {
  const { ok, run, owner, alice, bob, agent, write } = await seeded();
  await write("resource://notes/big.txt", "x".repeat(2 * 1024 * 1024 + 1));
  await write("resource://notes/private/program", "a\0b");
  // none was looked for yet
  expect((await ok(alice, Unread)).indexes[0]).toMatchObject({ files: [], total: 0 });
  await ok(alice, Search, { query: "anything" });
  const notes = {
    project: "resource://notes",
    files: [
      { path: "big.txt", reason: "size" },
      { path: "photo.png", reason: "kind" },
      { path: "private/program", reason: "kind" },
    ],
    total: 3,
    partial: false,
  };
  // nothing of dot folders, and a nested project's files are its own
  expect((await ok(alice, Unread)).indexes).toEqual([
    notes,
    { project: "resource://notes/site", files: [], total: 0, partial: false },
  ]);
  const under = await ok(alice, Unread, { under: "resource://notes/private" });
  expect(under.indexes[0].files).toEqual([{ path: "private/program", reason: "kind" }]);
  // several folders in one question, only files of some kinds
  const [big, folder] = ["resource://notes", "resource://notes/private"];
  const { indexes } = await ok(alice, Unread, { folders: [big, folder], extensions: [".TXT"] });
  expect(indexes.map((i: Json) => [i.folder, i.project, i.total])).toEqual([
    [big, "resource://notes", 1],
    [big, "resource://notes/site", 0],
    [folder, "resource://notes", 0],
  ]);
  const counted = { folders: [big, folder], unread: ["txt"] };
  expect((await ok(agent, Status, counted)).indexes.map((i: Json) => i.unread)).toEqual([1, 0, 0]);
  expect((await ok(alice, Status)).indexes[0]).not.toHaveProperty("unread");
  // a file hidden from a caller is neither listed nor counted
  await owner("setRules", [{ path: "resource://notes/private", mode: "hidden", role: "viewer" }]);
  const theirs = (await ok(bob, Unread)).indexes[0];
  expect(theirs).toMatchObject({ total: 2, files: notes.files.slice(0, 2) });
  expect((await run(bob, Unread, { folders: [folder] })).status).not.toBe(200);
  // an agent learns of a file left out what its user may
  expect((await ok(agent, Unread)).indexes[0].files).toContainEqual(notes.files[0]);
});

test("a file of another type is found through its adapter, each section with its place", async () => {
  const { ok, alice, write } = await seeded();
  await write("resource://notes/guide/report.pages", "First words.\n\nThe deposit arrived.");
  const { results } = await ok(alice, Search, { query: "deposit", text: true });
  expect(results).toMatchObject([{ path: "guide/report.pages", key: "page-2", page: 2 }]);
  expect(results[0].text).toContain("The deposit arrived.");
  expect(results[0].startLine).toBeUndefined();
});

test("a section is one result, whichever of its pieces is found, with its whole text", async () => {
  const { ok, alice, write } = await seeded();
  const long = Array.from({ length: 60 }, (_, i) => `Paragraph ${i} speaks of the harbour.`);
  await write("resource://notes/long.md", `# Harbour\n\n${long.join("\n\n")}\n\nThe lighthouse.`);
  await write("resource://notes/data.json", '{\n  "harbour": "a lighthouse"\n}\n');
  const found = async (query: string) =>
    (await ok(alice, Search, { query, text: true, extensions: ["md"] })).results;
  const all = await found("harbour");
  expect(all.map((r: Json) => r.key)).toEqual(["harbour"]);
  expect(all[0].text).toBe(`${long.join("\n\n")}\n\nThe lighthouse.`);
  const [end] = await found("lighthouse");
  expect(end).toMatchObject({ key: "harbour", startLine: 1 });
  expect(end.snippet).toContain("lighthouse");
  // code and data as they are written
  const { results } = await ok(alice, Search, {
    query: "lighthouse",
    text: true,
    extensions: ["json"],
  });
  expect(results[0].text).toBe('{\n  "harbour": "a lighthouse"\n}');
});

test("an index and the chain that fills it set right what one of them lost", async () => {
  const { h, ok, alice } = await seeded();
  const find = async () => uris((await ok(alice, Search, { query: "vector rayleigh" })).results);
  const all = await find();
  expect(all).toHaveLength(3);
  const invoke = (method: string, ...args: unknown[]) =>
    h.api("fragment", `${RT}/org.statewalker.search`, "invoke", RT, ID, method, args, {
      appRuntime: RT,
    });
  await invoke("remove", "resource://notes", "guide/setup.md");
  const ghost = { path: "ghost.md", hash: "h", sections: [{ key: "g", title: "G" }] };
  await invoke("put", "resource://notes", ghost, [["0.0", "G\nrayleigh"]]);
  h.sleep();
  expect(await find()).toEqual(all);
  expect((await ok(alice, Status, {})).indexes[0].documents).toBe(3);
});

test("a project whose folder's name an address reads otherwise has its index, which is chosen", async () => {
  const { ok, alice, write } = await seeded();
  const project = "resource://notes/app %231";
  await write(`${project}/.project/manifest.json`, JSON.stringify({ name: "App" }));
  await write(`${project}/a%23.md`, "# Zebra\nStripes everywhere.");
  const found = async () => uris((await ok(alice, Search, { query: "stripes" })).results);
  expect(await found()).toEqual([`${project}/a%23.md`]);
  await write(`${project}/b.md`, "# More\nStripes again.");
  expect((await found()).sort()).toEqual([`${project}/a%23.md`, `${project}/b.md`]);
});
