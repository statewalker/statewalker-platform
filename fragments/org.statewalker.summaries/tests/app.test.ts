// The summaries on their own test application, with the chain that reads the documents, the search,
// the jobs and the model of model.ts: what is made and when, who is told what, and that nothing is
// asked twice.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { commandsOf, type JobInfo, withServer } from "@statewalker/core.sdk";
import { asAgent, withinFiles } from "@statewalker/core.sdk/access/tokens";
import buildRuntime from "@statewalker/fragment.build";
import { server as buildServer } from "@statewalker/fragment.build/server";
import collections from "@statewalker/fragment.collections";
import { MakeCollection } from "@statewalker/fragment.collections/api";
import searchRuntime from "@statewalker/fragment.search";
import { GetBlock, type Hit, Reindex, Search } from "@statewalker/fragment.search/api";
import { server as searchServer } from "@statewalker/fragment.search/server";
import filesRuntime from "@statewalker/system.files";
import { Delete, FilesInfo, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import jobs from "@statewalker/system.jobs";
import { CancelJob, ListJobs } from "@statewalker/system.jobs/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { beforeEach, expect, test, vi } from "vitest";
import * as api from "../src/api.js";
import { LIMITS } from "../src/summaries.js";
import modelFragment, { model, reset } from "./model.js";

const fragments = [
  l10n,
  workbench,
  withServer(filesRuntime, filesServer),
  withServer(buildRuntime, buildServer),
  withServer(searchRuntime, searchServer),
  jobs,
  modelFragment,
  collections,
  await fragmentPackage(new URL("..", import.meta.url)),
];
const N = "resource://notes";
/** Longer than what is its own summary. */
const long = (first: string) => `# ${first}\n\n${`Words that say nothing of it. `.repeat(20)}\n`;
const FILES = {
  "house/roof.md": long("Roof repairs in spring"),
  "house/garden.md": long("Garden plan with a pond"),
  "trips/lisbon.md": long("Lisbon by train"),
  "list.txt": "Milk, bread and 12 eggs.\n",
};

/** The files the model was asked about, by their headings. */
const headings = () => model.asked.flatMap((a) => /^# (.*)$/m.exec(a.user)?.[1] ?? []);

beforeEach(() => {
  reset();
  Object.assign(LIMITS, { restMs: 0, lookMs: 20, betweenMs: 50 });
});

async function start(files: Record<string, string> = FILES) {
  const app = await testApplication(fragments, { owner: "alice" });
  const c = commandsOf(app, api);
  const write = (path: string, text: string) => app.run(WriteFile, { uri: `${N}/${path}`, text });
  for (const [path, text] of Object.entries(files)) await write(path, text);
  await app.run(Reindex, {});
  const mine = async () => (await c.status({})).projects.find((p) => p.project === N);
  /** Until nothing is missing and nothing works. */
  const rested = () =>
    vi.waitFor(
      async () => {
        const { working, projects } = await c.status({});
        expect(working).toBe(false);
        expect(projects.filter((p) => p.on).map((p) => p.waiting)).toEqual(
          projects.filter((p) => p.on).map(() => 0),
        );
      },
      { timeout: 20_000, interval: 50 },
    );
  const on = async () => {
    await c.turnOn({ project: N });
    await rested();
  };
  const find = async (query: string, more: object = {}) =>
    (await app.run(Search, { query, ...more })).results;
  return { app, c, write, mine, rested, on, find };
}

test("off until an owner turns it on: what it will read is told before", async () => {
  const { c, app, mine, on } = await start();
  await app.call("share", "bob", "editor");
  expect(model.asked).toEqual([]);
  expect(await mine()).toMatchObject({ on: false, files: 4, waiting: 4, tokens: 2000 });
  expect(await c.overview({ uri: N })).toEqual({ uri: N, state: "off", entries: [] });
  await expect(app.runAs("bob", api.TurnOn, { project: N })).rejects.toThrow();
  await expect(c.turnOn({ project: `${N}/none` })).rejects.toThrow("no such project");
  model.ready = false;
  await expect(c.turnOn({ project: N })).rejects.toThrow("No model");
  model.ready = true;
  await on();
  // the short one costs nothing; the folder of one file has no summary of its own
  expect(model.asked).toHaveLength(4);
  expect(new Set(model.asked.map((a) => `${a.options?.use} ${a.options?.for}`))).toEqual(
    new Set([`fast ${api.ID}`]),
  );
  expect(await mine()).toMatchObject({ on: true, waiting: 0, tokens: 0 });
}, 60_000);

test("a summary found takes no section's place, and is left out where the file is found anyway", async () => {
  const { on, write, find } = await start();
  await write("bills.md", "Paid: books on roofology, roofology and roofology.\n");
  await write("house/roof.md", `${long("Roof repairs in spring")}\n## Books\n\nNone on roofs.\n`);
  await on();
  const said = (hits: Hit[]) => hits.map((h) => [h.path, h.summary ?? false]).sort();
  await vi.waitFor(async () =>
    expect(said(await find("roofology", { limit: 2 }))).toEqual([
      ["bills.md", false],
      ["house/roof.md", true],
    ]),
  );
  // its text gets what the sections leave
  const cut = await find("roofology", { limit: 2, size: 500 });
  expect(cut.find((h: Hit) => h.summary)?.text).toContain("About Roof repairs");
  // of one file its own words are enough
  const both = await find("roofology spring", { extensions: ["md"], by: ["words"] });
  expect(both.filter((h: Hit) => h.path === "house/roof.md").map((h: Hit) => h.summary)).toEqual([
    undefined,
  ]);
}, 60_000);

test("an overview: the folders and the files, each with what it is about", async () => {
  const { c, on, write, rested } = await start();
  await write("house/costs/a.md", long("Costs of the kitchen"));
  await on();
  const top = await c.overview({ uri: N });
  expect(top).toMatchObject({
    state: "ready",
    summary: "A set: house/, trips/lisbon.md, list.txt",
  });
  expect(top.entries.map((e) => [e.path, e.files, e.summary])).toEqual([
    ["house/", 3, "A set: costs/a.md, garden.md, roof.md"],
    ["trips/", 1, undefined],
    ["list.txt", undefined, "Milk, bread and 12 eggs."],
  ]);
  const house = await c.overview({ uri: `${N}/house`, from: 1, limit: 1, size: 1000 });
  expect(house.entries.map((e) => e.path)).toEqual(["garden.md"]);
  expect(house.more).toBe(1);
  expect(await c.overview({ uri: `${N}/house/roof.md` })).toEqual({
    uri: `${N}/house/roof.md`,
    state: "ready",
    summary: "About Roof repairs in spring",
    entries: [],
  });
  expect((await c.overview({})).entries).toMatchObject([
    { uri: N, path: "notes/", files: 5, summary: top.summary },
  ]);
  await expect(c.overview({ uri: "resource://nowhere/x" })).rejects.toThrow("Nothing there");
  await rested();
}, 60_000);

test("a person reads them: the list of a project, its folders, and the properties of a file", async () => {
  const { app, on } = await start();
  await app.call("share", "bob", "viewer");
  await on();
  const page = new Subscriber("bob", await app.connect("bob"));
  const { surfaceId } = await app.runAs("bob", api.ShowAbout, { uri: N });
  const view = () => page.model(surfaceId);
  await vi.waitFor(() =>
    expect(view()).toMatchObject({
      summary: "A set: house/garden.md, house/roof.md, trips/lisbon.md, list.txt",
      entries: [
        { name: "house/", files: "Files with text: 2" },
        { name: "trips/", summary: "Its files have summaries of their own." },
        { name: "list.txt", summary: "Milk, bread and 12 eggs." },
      ],
    }),
  );
  await page.act(surfaceId, "open", { uri: `${N}/house`, kind: "folder" });
  await vi.waitFor(() =>
    expect((view().entries as { summary: string }[]).map((e) => e.summary)).toEqual([
      "About Garden plan with a pond",
      "About Roof repairs in spring",
    ]),
  );
  await page.act(surfaceId, "up");
  await page.act(surfaceId, "up");
  await vi.waitFor(() =>
    expect(view()).toMatchObject({ name: "All projects", up: [], entries: [{ uri: N }] }),
  );
  await expect(app.runAs("bob", api.ShowAbout, { uri: "resource://no/x" })).rejects.toThrow(
    "Nothing there",
  );

  // the owner's view leads there, a row of a list does not show it, the properties do
  const owner = new Subscriber("alice", await app.connect("alice"));
  const { surfaceId: summaries } = await app.run(api.ShowSummaries, {});
  await owner.act(summaries, "about", { project: N });
  await vi.waitFor(() => expect(owner.model(api.aboutView("alice"))?.uri).toBe(N));
  const uri = `${N}/house/roof.md`;
  const fields = async (detailed: boolean) =>
    (await app.runAs("bob", FilesInfo, { uris: [uri], detailed })).files;
  expect(JSON.stringify(await fields(false))).not.toContain("About Roof");
  expect(JSON.stringify(await fields(true))).toContain('"value":"About Roof repairs in spring"');
}, 60_000);

test("the open list follows: it leads an owner to where they are turned on, then shows them", async () => {
  const { app, on } = await start();
  await app.call("share", "bob", "viewer");
  const open = async (user: string) => {
    const page = new Subscriber(user, await app.connect(user));
    const { surfaceId } = await app.runAs(user, api.ShowAbout, {});
    await page.until(() => page.model(surfaceId)?.note);
    return { page, surfaceId, view: () => page.model(surfaceId) };
  };
  const alice = await open("alice");
  const bob = await open("bob");
  expect(alice.view()).toMatchObject({ note: expect.stringContaining("You can"), turns: [{}] });
  expect(bob.view()).toMatchObject({ note: expect.stringContaining("An owner"), turns: [] });
  await alice.page.act(alice.surfaceId, "turn", {});
  await alice.page.until(() => alice.page.model(api.summariesView("alice")));
  await on();
  for (const { page, view } of [alice, bob]) {
    await page.until(() => view()?.entries?.[0]?.summary?.startsWith("A set"));
    expect(view()).toMatchObject({ note: "", turns: [], entries: [{ name: "notes/" }] });
  }
}, 60_000);

test("only what changed is asked again; the same text, wherever it lies, never", async () => {
  const { c, app, on, write, rested, mine } = await start();
  await on();
  model.asked = [];
  await write("copy/of/roof.md", FILES["house/roof.md"]);
  await write("house/garden.md", long("Garden plan with a bench"));
  await vi.waitFor(async () => expect((await mine())?.waiting).toBe(0), { timeout: 20_000 });
  await vi.waitFor(async () => {
    expect((await c.overview({ uri: N })).summary).toContain("copy/of/roof.md");
  }, 20_000);
  await rested();
  expect(headings()).toEqual(["Garden plan with a bench"]);
  expect((await c.overview({ uri: `${N}/house/garden.md` })).summary).toContain("bench");
  // gone: so is what was said of it
  await app.run(Delete, { uri: `${N}/copy/of/roof.md`, confirm: false });
  await vi.waitFor(async () => {
    const { summary } = await c.overview({ uri: N });
    expect(summary).toBeDefined();
    expect(summary).not.toContain("copy");
  }, 20_000);
}, 90_000);

test("the search finds a file by its summary, marked as one; not where it is told to leave them out", async () => {
  const { c, app, on, find } = await start();
  await on();
  // a word only the model wrote
  await vi.waitFor(async () => expect(await find("Lisbonology")).toHaveLength(1), 10_000);
  const [hit] = await find("Lisbonology", { size: 1000 });
  expect(hit).toMatchObject({
    uri: `${N}/trips/lisbon.md`,
    summary: true,
    snippet: "About Lisbon by train",
    text: "About Lisbon by train",
  });
  const { block } = await app.run(GetBlock, { uri: hit?.uri ?? "", key: hit?.key ?? "" });
  expect(block).toMatchObject({ summary: true, text: "About Lisbon by train" });
  expect(await find("Lisbonology", { summaries: false })).toEqual([]);
  expect((await find("Lisbon train")).map((h: Hit) => !!h.summary)).toEqual([false]);
  await c.turnOff({ project: N });
  await vi.waitFor(async () => expect(await find("Lisbonology")).toEqual([]), 10_000);
  // and nothing is kept of them
  await vi.waitFor(async () => expect((await c.status({})).working).toBe(false), 10_000);
  expect((await c.status({})).projects[0]?.waiting).toBe(4);
}, 60_000);

test("who may not read a file is told of no summary it is in", async () => {
  const { app, on, find } = await start();
  await app.call("share", "bob", "viewer");
  await app.call("setRules", [{ path: `${N}/house/roof.md`, mode: "hidden", user: "bob" }]);
  await on();
  const { uri: collection } = await app.run(MakeCollection, { title: "All", files: ["notes"] });
  const told = (user: string, uri: string) => app.runAs(user, api.Overview, { uri });
  await vi.waitFor(async () => {
    const all = await told("alice", collection);
    expect(all.summary).toContain("notes/house/roof.md");
    // a collection has first questions, for who may read what they were made from; a folder none
    expect(all.questions).toEqual(["What is it?", "Why so?"]);
    expect(await told("alice", `${N}/house`)).not.toHaveProperty("questions");
  }, 20_000);
  await vi.waitFor(async () => expect(await find("Roofology")).toHaveLength(1), 10_000);
  for (const uri of [N, `${N}/house`, collection]) {
    const { state, summary, questions } = await told("bob", uri);
    expect({ uri, state, summary, questions }).toEqual({ uri, state: "none" });
  }
  const seen = JSON.stringify([
    await told("bob", N),
    await told("bob", `${N}/house`),
    await told("bob", collection),
    await app.runAs("bob", api.Overview, {}),
    await app.runAs("bob", Search, { query: "Roofology" }),
  ]);
  expect(seen).not.toMatch(/roof/i);
  expect(seen).toContain("Garden plan");
  await expect(told("bob", `${N}/house/roof.md`)).rejects.toThrow();
}, 60_000);

test("a member's agent held to a collection is told of its documents alone", async () => {
  const { app, on } = await start();
  await on();
  const token = withinFiles(asAgent(await app.host.login("alice"), "assistant"), ["notes/house"]);
  const res = await app.host.fetch(
    new Request("http://local/api/runtime/run", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: app.runtime, args: [api.Overview.id, {}] }),
    }),
  );
  const { entries } = ((await res.json()) as { value: { entries: api.Entry[] } }).value;
  expect(entries).toMatchObject([{ path: "notes/", files: 2 }]);
  expect(entries[0]?.summary).toBeUndefined();
}, 60_000);

test("a model without an answer is not asked again until told so; one that fails stops the work", async () => {
  const { c, on, write, rested, mine } = await start();
  model.dumb = "Lisbon";
  await on();
  expect(await mine()).toMatchObject({ failed: 1, waiting: 0 });
  const asked = () => model.asked.filter((a) => a.user.includes("Lisbon")).length;
  const before = asked();
  await write("more.md", long("More of it"));
  await vi.waitFor(async () => {
    expect((await c.overview({ uri: `${N}/more.md` })).state).toBe("ready");
  }, 20_000);
  await rested();
  expect(asked()).toBe(before);
  model.dumb = "";
  await c.update({});
  await vi.waitFor(async () => expect((await mine())?.failed).toBe(0), 20_000);
  await rested();

  model.broken = "The month's tokens are used up";
  await write("last.md", long("The last one"));
  await vi.waitFor(
    async () => {
      const { stopped, working } = await c.status({});
      expect([working, stopped]).toEqual([false, model.broken]);
    },
    { timeout: 60_000, interval: 200 },
  );
  // the limit is known to be reached: no job is started to fail
  model.broken = "";
  model.used = { ...model.used, tokens: 10, limit: 10 };
  model.asked = [];
  await write("last.md", long("The very last one"));
  await new Promise((r) => setTimeout(r, 500));
  expect([(await c.status({})).working, model.asked.length]).toEqual([false, 0]);
  model.used = { ...model.used, limit: 100 };
  await c.update({});
  await rested();
  expect((await c.overview({ uri: `${N}/last.md` })).summary).toContain("very last");
}, 120_000);

test("a text the provider refuses holds up neither the others nor the folders", async () => {
  const { c, on, mine, write } = await start();
  model.refused = "Roof repairs";
  await on();
  expect(await mine()).toMatchObject({ waiting: 0, failed: 1 });
  expect(model.refusals).toBe(3);
  expect((await c.overview({ uri: `${N}` })).state).toBe("ready");
  // alone, it is told from a model that answers nothing
  await write("house/roof.md", long("Roof repairs in autumn"));
  await vi.waitFor(async () => expect(model.refusals).toBe(6), { timeout: 60_000, interval: 100 });
  await vi.waitFor(async () => {
    expect((await c.status({})).working).toBe(false);
    expect(await mine()).toMatchObject({ waiting: 0, failed: 1 });
  }, 20_000);
}, 120_000);

test("two folders that hold the same: who sees one is not told where the other is", async () => {
  const { app, c, on, write } = await start();
  for (const folder of ["buyout/x", "public/x"])
    for (const name of ["a", "b", "c"]) await write(`${folder}/${name}.md`, long(`Text ${name}`));
  await app.call("share", "bob", "viewer");
  await app.call("setRules", [{ path: `${N}/buyout`, mode: "hidden", user: "bob" }]);
  await on();
  const { summary } = await app.runAs("bob", api.Overview, { uri: `${N}/public/x` });
  expect(summary).toBe("A set: a.md, b.md, c.md");
  expect((await c.overview({ uri: `${N}/buyout/x` })).summary).toBe(summary);
}, 60_000);

test("among the summaries of hundreds of files the search still finds the files' own words", async () => {
  const { on, write, find } = await start();
  for (let i = 0; i < 200; i++)
    await write(`bills/${i}.md`, `# Invoice number ${i}\n\n${`Paid by post ${i}. `.repeat(40)}\n`);
  await on();
  const own = async (more: object) =>
    (await find("invoice", more)).filter((h: Hit) => !h.summary).length;
  // the search has the summaries
  await vi.waitFor(async () => expect(await find("Invoiceology")).not.toEqual([]), 30_000);
  expect(await own({ limit: 50 })).toBe(50);
  expect(await own({ limit: 10, summaries: false })).toBe(10);
}, 120_000);

test("a job stopped while files rest does not start again by itself", async () => {
  const { app, c, on, write } = await start();
  await on();
  LIMITS.restMs = 60_000;
  model.asked = [];
  await write("late.md", long("Late"));
  await vi.waitFor(async () => expect((await c.status({})).working).toBe(true), 10_000);
  const { jobs } = await app.run(ListJobs, {});
  await app.run(CancelJob, { job: jobs.find((j: JobInfo) => !j.ended)?.id ?? "" });
  await vi.waitFor(async () => expect((await c.status({})).working).toBe(false), 10_000);
  await new Promise((r) => setTimeout(r, 500));
  expect([(await c.status({})).working, model.asked]).toEqual([false, []]);
}, 60_000);

test("files that still change are waited for", async () => {
  const { c, on, write, rested } = await start();
  await on();
  LIMITS.restMs = 3000;
  model.asked = [];
  for (const n of [1, 2, 3]) {
    await write("draft.md", long(`Draft ${n}`));
    await new Promise((r) => setTimeout(r, 300));
  }
  await rested();
  expect(headings()).toEqual(["Draft 3"]);
  expect((await c.overview({ uri: `${N}/draft.md` })).summary).toBe("About Draft 3");
}, 60_000);

test("a choice of the files; the view tells the cost, and turns it on and off", async () => {
  const { app, c, mine, rested } = await start();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await c.showSummaries({});
  await tab.until(() => tab.model(surfaceId)?.off?.length);
  expect(tab.model(surfaceId).off).toMatchObject([
    { project: N, detail: "Files with text: 4 · the model reads up to 2\u202f000 tokens" },
  ]);
  await c.turnOn({ project: N, extensions: [".MD"], exclude: ["/trips/"] });
  await rested();
  expect(await mine()).toMatchObject({ files: 2, extensions: ["md"], exclude: ["trips"] });
  expect(model.asked.some((a) => /Lisbon|Milk/.test(a.user))).toBe(false);
  await tab.until(() => tab.model(surfaceId).on?.[0]?.detail.includes("all summed up"));
}, 60_000);
