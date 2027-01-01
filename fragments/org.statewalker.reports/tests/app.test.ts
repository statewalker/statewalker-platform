// The reports on their own test application, with the chain that reads the documents, the jobs and
// the model of model.ts: a report of each shape, what is left out, what is told when documents
// change, and a page a person has changed.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { commandsOf, defineFragment, provide, withServer } from "@statewalker/core.sdk";
import { asAgent, withinFiles } from "@statewalker/core.sdk/access/tokens";
import buildRuntime from "@statewalker/fragment.build";
import { server as buildServer } from "@statewalker/fragment.build/server";
import collections from "@statewalker/fragment.collections";
import { MakeCollection } from "@statewalker/fragment.collections/api";
import markdown from "@statewalker/fragment.markdown";
import filesRuntime from "@statewalker/system.files";
import { DocumentEditor, ReadFile, StatFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import jobs from "@statewalker/system.jobs";
import { CancelJob, GetJob } from "@statewalker/system.jobs/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { beforeEach, expect, test } from "vitest";
import * as api from "../src/api.js";
import modelFragment, { model, reset } from "./model.js";

/** Makes files that hold the Markdown they are made of; there is no Word here. */
const maker = defineFragment({
  id: "test.maker",
  contributes: [
    provide(DocumentEditor, {
      level: "resource",
      extensions: [".xlsx", ".pptx"],
      create: () => ({
        make: async (markdown: string) => ({ bytes: new TextEncoder().encode(markdown), left: [] }),
      }),
    }),
  ],
});
const fragments = [
  maker,
  l10n,
  workbench,
  withServer(filesRuntime, filesServer),
  withServer(buildRuntime, buildServer),
  jobs,
  modelFragment,
  collections,
  markdown,
  await fragmentPackage(new URL("..", import.meta.url)),
];
const N = "resource://notes";
const SOURCES = {
  "papers/contract.md": "# Contract\n\nThe budget agreed is 1200 euros.\nThe roof is red.\n",
  "papers/bank.txt": "Anna paid 300 euros on 2026-05-02.\nBen paid 500 euros on 2026-04-01.\n",
};
beforeEach(reset);

async function start() {
  const app = await testApplication(fragments, { owner: "alice" });
  const c = commandsOf(app, api);
  const write = (path: string, text: string) => app.run(WriteFile, { uri: `${N}/${path}`, text });
  const read = async (uri: string) => (await app.run(ReadFile, { uri })).text ?? "";
  for (const [path, text] of Object.entries(SOURCES)) await write(path, text);
  const { uri: collection } = await app.run(MakeCollection, { title: "House", files: ["notes"] });
  const ended = async (job: string) => {
    const end = Date.now() + 20_000;
    for (;;) {
      const now = await app.run(GetJob, { job });
      if (now.ended !== undefined) return now;
      if (Date.now() > end) throw new Error("timed out");
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  /** Makes a report, waits for it, and answers its page. */
  const make = async (recipe: string, about?: string) => {
    const { job, uri } = await c.makeReport({ collection, recipe, ...(about && { about }) });
    const { status, error } = await ended(job);
    expect(error).toBeUndefined();
    expect(status).toBe("complete");
    return { uri, text: await read(uri) };
  };
  return { app, c, write, read, collection, ended, make };
}
const bodyOf = (text: string) => text.replace(/\n\[\/\/\]: .*\n$/, "");
/** What the page says, and after it what it leaves out. */
const partsOf = (text: string) => bodyOf(text).split("*Left out") as [string, string?];

test("a summary: its statements cite exact words, what is not in them is left out and counted", async () => {
  const { make, c, collection } = await start();
  const sections = model.report;
  model.invented = ["The roof is green."];
  model.report = (facts) => {
    const made = sections(facts) as { sections: { paragraphs: { statements: object[] }[] }[] };
    made.sections[0]?.paragraphs.push({
      statements: [
        { text: "The budget agreed is 1300 euros.", facts: [3] },
        { text: "The roof is new.", facts: [4] },
        { text: "It is a nice house.", facts: [] },
      ],
    });
    return made;
  };
  const { uri, text } = await make("summary", "the money");
  expect(uri).toBe(`${N}/reports/house-summary.md`);
  const body = bodyOf(text);
  expect(body).toMatch(/^# Summary: House\n\n## All\n\n/);
  expect(body).toContain(
    'The budget agreed is 1200 euros. [3](../papers/contract.md#contract "The budget agreed is 1200 euros.")',
  );
  expect(body).toMatch(
    /\n3\. \[notes\/papers\/contract\.md, lines? .*\]\(\.\.\/papers\/contract\.md#contract\): “The budget/,
  );
  const [said, left] = partsOf(text);
  for (const out of ["green", "1300", "new", "nice"]) expect(said).not.toContain(out);
  // each thing left out, with why; invented words were no fact at all
  expect(left).toContain("clearly say it: 3.");
  expect(left).toContain(
    "- The budget agreed is 1300 euros.  \n  1300 does not stand in its sources.",
  );
  expect(left).toContain("- The roof is new.  \n  The texts do not say it");
  expect(left).not.toContain("green");
  // the many small requests use the fast model; each is this fragment's
  expect(model.asked.map((a) => [a.tool, a.options?.use, a.options?.for])).toEqual([
    ["facts", "fast", api.ID],
    ["report", undefined, api.ID],
    ["verdicts", undefined, api.ID],
  ]);
  expect(model.asked[1]?.user).toContain("adds: the money");
  const { reports, making } = await c.listReports({ collection });
  expect(making).toEqual([]);
  expect(reports).toMatchObject([
    { uri, title: "Summary: House", recipe: "summary", collection, state: "current" },
  ]);
}, 60_000);

test("a table is a CSV too; a cell that is not confirmed says so", async () => {
  const { make, read } = await start();
  model.report = () => ({
    columns: ["Who", "Paid", "Mood"],
    rows: [
      [
        { text: "Anna", facts: [1] },
        { text: "300", facts: [1] },
        { text: "glad", facts: [1] },
      ],
      [
        { text: "Ben", facts: [2] },
        { text: "500", facts: [2] },
        { text: "", facts: [] },
      ],
      [
        { text: "Ben", facts: [] },
        { text: "500", facts: [2] },
        { text: "", facts: [] },
      ],
    ],
  });
  const { uri, text } = await make("table");
  const plain = bodyOf(text).replace(/ \[\d+\]\([^)]*\)/g, "");
  expect(plain).toContain(
    "| Who | Paid | Mood |\n| --- | --- | --- |\n| Anna | 300 | *left out* |\n| Ben | 500 |  |",
  );
  expect(plain.split("*Left out")[0]?.match(/\| Ben \|/g)).toHaveLength(1);
  // its other cells go with the name of a row, and are listed too
  expect(plain.split("*Left out")[1]).toMatch(
    /- Ben, Paid: 500 *\n *The name of its row was left out/,
  );
  expect(plain).toContain("- Anna, Mood: glad  \n  The texts do not say it");
  expect(await read(uri.replace(".md", ".csv"))).toBe("Who,Paid,Mood\r\nAnna,300,\r\nBen,500,\r\n");
}, 60_000);

test("a report is saved as an Office file beside its page, which is no document of its own", async () => {
  const { make, c, app, collection } = await start();
  const made = async (uri: string) =>
    atob((await app.run(ReadFile, { uri, encoding: "base64" })).base64 ?? "");
  model.report = () => ({
    columns: ["Who", "Paid"],
    rows: [
      [
        { text: "Anna", facts: [1] },
        { text: "300", facts: [1] },
      ],
    ],
  });
  const { uri } = await make("table");
  const book = await c.saveReportAs({ report: uri, format: "xlsx" });
  expect(book).toEqual({ uri: uri.replace(".md", ".xlsx") });
  // the values alone: the numbers of the sources would make text of them
  expect(await made(book.uri)).toContain("| Anna | 300 |");
  const slides = await c.saveReportAs({ report: uri, format: "pptx" });
  expect(await made(slides.uri)).toMatch(/\| Anna \\\[\d\\\] \| 300 \\\[\d\\\] \|/);
  // the next one is written beside it
  const next = await c.saveReportAs({ report: uri, format: "pptx" });
  expect(next.uri).toBe(uri.replace(".md", "-2.pptx"));
  expect((await c.listReports({ collection })).reports).toMatchObject([
    { state: "current", table: true },
  ]);
  await expect(c.saveReportAs({ report: uri, format: "docx" })).rejects.toThrow("makes .docx");
  await expect(
    c.saveReportAs({ report: `${N}/papers/contract.md`, format: "pptx" }),
  ).rejects.toThrow("is no report");
}, 60_000);

test("a timeline is in order; questions, a quiz and a mind map", async () => {
  const { make } = await start();
  const cited = (text: string) => bodyOf(text).replace(/ \[\d+\]\([^)]*\)/g, "");
  model.report = (facts) => ({
    events: facts.slice(0, 2).map((text, i) => ({
      date: text.slice(-11, -1),
      when: text.slice(-11, -1),
      text,
      facts: [i + 1],
    })),
  });
  expect(cited((await make("timeline")).text)).toContain(
    "- **2026-04-01**: Ben paid 500 euros on 2026-04-01.\n- **2026-05-02**: Anna paid",
  );
  model.report = () => ({
    questions: [
      { question: "What is the budget?", answer: [{ text: "1200 euros.", facts: [3] }] },
      { question: "Who built it?", answer: [{ text: "Carl.", facts: [3] }] },
    ],
  });
  const questions = cited((await make("questions")).text);
  expect(questions).toContain("## What is the budget?\n\n1200 euros.");
  expect(partsOf(questions)[0]).not.toContain("Who built it");
  model.report = () => ({
    questions: [
      {
        question: "roof?",
        options: ["red", "roof"],
        right: 1,
        why: "The roof is red.",
        facts: [4],
      },
      { question: "No such option", options: ["a", "b"], right: 3, why: "x", facts: [4] },
    ],
  });
  const quiz = cited((await make("quiz")).text);
  expect(quiz).toContain(
    "### 1. roof?\n\n- A. red\n- B. roof\n\n## Answers\n\n1. **A. red** The roof is red.",
  );
  expect(quiz).not.toContain("No such");
  model.report = () => ({
    nodes: [
      { text: 'roof "red"', parent: 0, facts: [4] },
      { text: "euros", parent: 9, facts: [3] },
      { text: "budget", parent: 2, facts: [3] },
      { text: "garden", parent: 0, facts: [3] },
      { text: "agreed", parent: 4, facts: [3] },
    ],
  });
  const map = cited((await make("map")).text);
  expect(map).toContain(
    '```mermaid\nmindmap\n  root(("Mind Map: House"))\n    n0["roof red"]\n    n1["euros"]\n      n2["budget"]\n```',
  );
  expect(map).toContain("- euros\n  - budget\n");
  expect(partsOf(map)[0]).not.toContain("garden");
}, 60_000);

test("whom an offer is from stands above its words: a comparison keeps its cells", async () => {
  const { make, write } = await start();
  await write(
    "papers/bank.txt",
    "Nordic Roofing, offer of 22 January\nThe guarantee is 20 years.\n",
  );
  await write(
    "papers/contract.md",
    "# Slateworks\n\n## Terms\n\nThe guarantee is 15 years.\n\n## Dates\n\nWe start in May.\n",
  );
  model.report = (facts) => {
    const cell = (text: string, of: string) => ({
      text,
      facts: [facts.findIndex((f) => f.includes(of)) + 1],
    });
    return {
      columns: ["Offer", "Guarantee", "Start"],
      rows: [
        [cell("Nordic Roofing", "Nordic"), cell("20 years", "20"), { text: "", facts: [] }],
        [cell("Slateworks", "15"), cell("15 years", "15"), cell("May", "May")],
      ],
    };
  };
  const text = bodyOf((await make("table")).text).replace(/ \[\d+\]\([^)]*\)/g, "");
  expect(text).toContain("| Nordic Roofing | 20 years |  |\n| Slateworks | 15 years | May |");
  const asked = model.asked.find((a) => a.tool === "verdicts")?.user ?? "";
  // how the document begins: the words that name whose offer it is
  expect(asked).toContain(
    'heading="Nordic Roofing, offer of 22 January / The guarantee is 20 years.">\nThe guarantee is 20',
  );
  expect(asked).toContain('heading="Slateworks › Dates">\nWe start in May.');
}, 60_000);

test("when its documents change it is outdated; made again it is replaced, one a person changed is kept", async () => {
  const { make, c, write, read, ended, app } = await start();
  const { uri, text } = await make("summary");
  // another report among the documents, and its own page, change nothing
  await write("reports/house-summary.csv", "x");
  expect((await c.listReports({})).reports.map((r) => r.state)).toEqual(["current"]);
  await write("papers/contract.md", "The budget agreed is 1500 euros.\n");
  expect((await c.listReports({})).reports.map((r) => r.state)).toEqual(["outdated"]);
  const again = await c.remakeReport({ report: uri });
  expect(again.uri).toBe(uri);
  await ended(again.job);
  expect(await read(uri)).toContain("1500");
  expect((await c.listReports({})).reports.map((r) => r.state)).toEqual(["current"]);
  await write("reports/house-summary.md", `${text}\nMy own words.\n`);
  const third = await c.remakeReport({ report: uri });
  expect(third.uri).toBe(uri.replace(".md", "-2.md"));
  await ended(third.job);
  expect(await read(uri)).toContain("My own words.");
  expect((await app.run(StatFile, { uri: third.uri })).exists).toBe(true);
}, 60_000);

test("an open view asks again when a file changes, and when a report is made", async () => {
  const { app, c, write, make } = await start();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await c.showReports({});
  await tab.until(() => tab.model(surfaceId)?.rev);
  const { rev } = tab.model(surfaceId);
  await write("papers/bank.txt", "Anna paid 400 euros on 2026-05-02.\n");
  await tab.until(() => tab.model(surfaceId).rev !== rev);
  const { rev: read } = tab.model(surfaceId);
  await make("summary");
  await tab.until(() => tab.model(surfaceId).rev !== read);
}, 60_000);

test("a project's own recipe; one stopped; what is refused", async () => {
  const { c, write, collection, app, ended, make } = await start();
  const recipe = `${N}/open.recipe.md`;
  await write("open.recipe.md", "---\ntitle: Open points\nshape: questions\n---\nWhat is open.\n");
  await write("bad.recipe.md", "---\nshape: poem\n---\nx\n");
  const { recipes } = await c.listRecipes({});
  expect(recipes.map((r) => r.id)).toEqual([
    "summary",
    "questions",
    "timeline",
    "table",
    "quiz",
    "map",
    recipe,
  ]);
  model.report = () => ({ questions: [{ question: "Q?", answer: [{ text: "red", facts: [4] }] }] });
  const own = await make(recipe);
  expect(own.uri).toBe(`${N}/reports/house-open.md`);
  expect(own.text).toContain("# Open points: House");
  expect(model.asked[0]?.user).toContain("What is open.");

  let open = () => {};
  model.gate = new Promise((r) => {
    open = r;
  });
  const { job } = await c.makeReport({ collection, recipe: "quiz" });
  await expect(c.makeReport({ collection, recipe: "quiz" })).rejects.toThrow("made already");
  expect((await c.listReports({})).making).toMatchObject([{ job, title: "Quiz: House" }]);
  await app.run(CancelJob, { job });
  open();
  expect((await ended(job)).status).toBe("cancelled");

  await expect(c.makeReport({ collection, recipe: "poem" })).rejects.toThrow("No recipe poem");
  await expect(c.makeReport({ collection: `${N}/x`, recipe: "quiz" })).rejects.toThrow("No coll");
  await expect(c.remakeReport({ report: `${N}/open.recipe.md` })).rejects.toThrow("no report");
  model.ready = false;
  await expect(c.makeReport({ collection, recipe: "quiz" })).rejects.toThrow("No model");
}, 60_000);

test("a document hidden from some of the page's readers is not used, whoever makes it", async () => {
  const { app, make, c, write } = await start();
  await app.call("share", "bob", "editor");
  await app.call("share", "carol", "viewer");
  await app.call("setRules", [{ path: `${N}/papers/bank.txt`, mode: "hidden", user: "carol" }]);
  const { text } = await make("summary");
  expect(text).toContain("1200");
  expect(text).not.toContain("bank");
  // its hidden line holds a time and fingerprints, whose digits are any
  expect(text.split("[//]: #")[0]).not.toMatch(/300|500/);
  expect(text).toContain("may read them: 1.");
  // each reader is told the same of its documents
  const states = async (user: string) =>
    (await app.runAs(user, api.ListReports, {})).reports.map((r: api.Report) => r.state);
  expect([await states("bob"), await states("carol")]).toEqual([["current"], ["current"]]);
  await write("papers/bank.txt", "Eve paid 700 euros.\n");
  expect([await states("bob"), await states("carol")]).toEqual([["current"], ["current"]]);
  await expect(
    app.runAs("carol", api.MakeReport, { collection: `${N}/x`, recipe: "quiz" }),
  ).rejects.toThrow();
  expect((await c.listReports({})).reports).toHaveLength(1);
}, 60_000);

/** Paid by whom, as a table of the first fact. */
const paid = () => ({
  columns: ["Who", "Paid"],
  rows: [
    [
      { text: "Anna", facts: [1] },
      { text: "300", facts: [1] },
    ],
  ],
});

test("a table's file that a person wrote or changed is kept", async () => {
  const { make, write, read } = await start();
  model.report = paid;
  const csv = "Who,Paid\r\nAnna,300\r\n";
  await write("reports/house-table.csv", "MY OWN FILE");
  const { uri } = await make("table");
  expect(uri).toBe(`${N}/reports/house-table-2.md`);
  expect(await read(`${N}/reports/house-table-2.csv`)).toBe(csv);
  expect(await read(`${N}/reports/house-table.csv`)).toBe("MY OWN FILE");
  // made again as it was, it is replaced; its table changed, it is not
  expect((await make("table")).uri).toBe(uri);
  await write("reports/house-table-2.csv", "Who,Paid,Note\r\nAnna,300,mine\r\n");
  expect((await make("table")).uri).toBe(`${N}/reports/house-table-3.md`);
  expect(await read(`${N}/reports/house-table-2.csv`)).toContain("mine");
}, 60_000);

test("who may not write there makes nothing, also when that is so only since the job began", async () => {
  const { app, collection, write, read, ended } = await start();
  await app.call("share", "bob", "editor");
  model.report = paid;
  const make = () => app.runAs("bob", api.MakeReport, { collection, recipe: "table" });
  const only = { path: N, mode: "read", user: "bob" };
  await write("reports/house-table.csv", "OWNER DATA");
  await app.call("setRules", [only]);
  await expect(make()).rejects.toThrow(/may not write/);
  expect(model.asked).toEqual([]);

  await app.call("setRules", []);
  let open = () => {};
  model.gate = new Promise((r) => {
    open = r;
  });
  const { job, uri } = await make();
  await app.call("setRules", [only]);
  open();
  expect((await ended(job)).error).toMatch(/may not write/);
  expect((await app.run(StatFile, { uri })).exists).toBe(false);
  expect(await read(`${N}/reports/house-table.csv`)).toBe("OWNER DATA");
}, 60_000);

test("a document hidden while the report is made is not in it", async () => {
  const { app, c, collection, ended } = await start();
  await app.call("share", "carol", "viewer");
  let open = () => {};
  model.gate = new Promise((r) => {
    open = r;
  });
  const { job, uri } = await c.makeReport({ collection, recipe: "summary" });
  const end = Date.now() + 10_000;
  while (!model.asked.length && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
  await app.call("setRules", [{ path: `${N}/papers/bank.txt`, mode: "hidden", user: "carol" }]);
  open();
  expect((await ended(job)).error).toContain("may read its documents any more");
  expect((await app.run(StatFile, { uri })).exists).toBe(false);
}, 60_000);

test("a document hidden from who may read the table alone is not used", async () => {
  const { app, make, read } = await start();
  await app.call("share", "bob", "viewer");
  // the page is hidden from bob as its source is; the CSV file beside it is not
  await app.call("setRules", [{ path: `${N}/**/*.md`, mode: "hidden", user: "bob" }]);
  model.report = paid;
  const { uri, text } = await make("table");
  expect(await read(uri.replace(".md", ".csv"))).toBe("Who,Paid\r\nAnna,300\r\n");
  expect(text).toContain("may read them: 1.");
  expect(model.asked[0]?.user).not.toContain("1200");
}, 60_000);

test("no document that every reader of the page may read: the reason is told", async () => {
  const { app, c, collection } = await start();
  await app.call("share", "bob", "editor");
  await app.call("setRules", [{ path: `${N}/papers`, mode: "hidden", user: "bob" }]);
  await expect(c.makeReport({ collection, recipe: "summary" })).rejects.toMatchObject({
    code: "not-for-all",
  });
}, 60_000);

test("an agent makes a report; one held to some files, from those alone and where it may write", async () => {
  const { app, collection, ended, read } = await start();
  const as = async (token: string, recipe: string) => {
    const answer = await app.host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: app.runtime,
          args: [api.MakeReport.id, { collection, recipe }],
        }),
      }),
    );
    // biome-ignore lint/suspicious/noExplicitAny: an answer is any JSON
    return ((await answer.json()) as any).value as { job: string; uri: string } | undefined;
  };
  const agent = asAgent(await app.host.login("alice"), "assistant");
  const made = await as(agent, "summary");
  expect((await ended(made?.job ?? "")).status).toBe("complete");
  const file = collection.slice("resource://".length);
  const held = await as(
    withinFiles(agent, [file, "notes/reports", "notes/papers/contract.md"]),
    "questions",
  );
  model.report = () => ({
    questions: [{ question: "Budget?", answer: [{ text: "1200 euros.", facts: [1] }] }],
  });
  expect((await ended(held?.job ?? "")).error).toBeUndefined();
  const reading = model.asked.filter((a) => a.tool === "facts").map((a) => a.user);
  expect(reading[0]).toContain("Anna paid");
  expect(reading[1]).toContain("1200");
  expect(reading[1]).not.toContain("Anna paid");
  expect(await read(held?.uri ?? "")).toContain("1200");
  // it may not write into the reports' folder
  expect(await as(withinFiles(agent, [file, "notes/papers"]), "quiz")).toBeUndefined();
}, 60_000);

test("one that failed stays on the list with its reason, until tried again or removed", async () => {
  const { c, collection, app, ended } = await start();
  const failing = async () => {
    // the model's answer is no report
    model.report = () => ({ quiz: "?" });
    const { job } = await c.makeReport({ collection, recipe: "summary" });
    expect((await ended(job)).status).toBe("errored");
    return job;
  };
  const first = await failing();
  const listed = await c.listReports({});
  expect(listed).toMatchObject({ reports: [], making: [] });
  expect(listed.failed).toEqual([
    { job: first, title: "Summary: House", error: expect.stringMatching(/\S/) },
  ]);
  // each sees their own
  await app.call("share", "carol", "read");
  expect((await app.runAs("carol", api.ListReports, {})).failed).toEqual([]);

  reset();
  const { job, uri } = await c.retryReport({ job: first });
  expect((await ended(job)).status).toBe("complete");
  expect(await c.listReports({})).toMatchObject({ failed: [], making: [], reports: [{ uri }] });
  await expect(c.retryReport({ job: first })).rejects.toMatchObject({ code: "not-failed" });

  const second = await failing();
  await c.forgetReport({ job: second });
  expect((await c.listReports({})).failed).toEqual([]);
}, 90_000);

/** Answers the question on `user`'s page, once it is there: `title` is its title. */
async function answer(tab: Subscriber, user: string, title: string, choice = "yes") {
  const box = dialogsView(user);
  // biome-ignore lint/suspicious/noExplicitAny: a view's data
  const dialog = (): any => tab.model(box)?.dialog;
  await tab.until(() => dialog()?.title === title);
  await tab.act(box, "answer", { id: dialog().id, choice, values: {} });
}

test("a report is deleted once its question is answered; its notice's Undo brings it back as it was", async () => {
  const { app, c, make, read } = await start();
  await app.run(ShowWorkbench);
  const tab = new Subscriber("alice", await app.connect("alice"));
  const { uri, text } = await make("summary");
  const { reports } = await c.listReports({});
  const kept = c.removeReport({ report: uri });
  await answer(tab, "alice", "Delete the report “Summary: House”?", "cancel");
  expect(await kept).toEqual({ cancelled: true });
  expect((await c.listReports({})).reports).toEqual(reports);
  const gone = c.removeReport({ report: uri });
  await answer(tab, "alice", "Delete the report “Summary: House”?");
  await gone;
  expect((await c.listReports({})).reports).toEqual([]);
  // biome-ignore lint/suspicious/noExplicitAny: a view object's data model is any JSON
  const notice = () => (tab.model(dialogsView("alice")) as any)?.notifications?.[0];
  await tab.until(() => notice());
  expect(notice().message).toBe("Report deleted: Summary: House");
  const [{ command, args }] = notice().actions;
  await tab.act(dialogsView("alice"), "run", { command, args });
  await expect.poll(async () => (await c.listReports({})).reports).toEqual(reports);
  expect(await read(uri)).toBe(text);
  await expect(c.restoreReport(args)).rejects.toMatchObject({ code: "exists" });
  const other = { report: `${N}/plan.md` };
  await expect(c.removeReport(other)).rejects.toMatchObject({ code: "not-a-report" });
  await expect(c.restoreReport({ ...other, text: "# Plan" })).rejects.toMatchObject({
    code: "not-a-report",
  });
}, 60_000);
