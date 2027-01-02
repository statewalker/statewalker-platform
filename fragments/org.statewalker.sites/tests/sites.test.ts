// A site written from files on the test application, with a model that follows rules (model.ts):
// what is planted without support never stays, a change rewrites only its pages, no page cites a
// file its readers cannot open, a person's text is kept.

import { ListJobs } from "@statewalker/system.jobs/api";
import { afterEach, beforeEach, expect, test } from "vitest";
import { NewSite, WriteSite } from "../src/api.js";
import { TIMES } from "../src/sites.js";
import { CONTENTS, ROOT, SITE, SOURCES, setup, until } from "./app.js";
import { model, reset } from "./model.js";

let app: Awaited<ReturnType<typeof setup>> | undefined;
const start = async (...args: Parameters<typeof setup>) => {
  app = await setup(...args);
  return app;
};
const times = { ...TIMES };
beforeEach(() => {
  reset();
  Object.assign(TIMES, { minute: 20, look: 50 });
});
afterEach(async () => {
  Object.assign(TIMES, times);
  await (app?.app as { close?: () => Promise<void> } | undefined)?.close?.();
  app = undefined;
});

test("a site is written topic by topic, each statement linked to its exact words", async () => {
  const a = await start();
  expect(await a.states()).toEqual({ "budget.md": "planned", "planning.md": "planned" });
  expect(await a.site()).toMatchObject({ status: "complete", starter: "alice" });
  expect(await a.states()).toEqual({ "budget.md": "current", "planning.md": "current" });
  const budget = await a.read("about/budget.md");
  expect(budget).toContain("# Budget");
  expect(budget).toContain(
    'The budget agreed is 1200 euros. [1](../src/contract.md "The budget agreed is 1200 euros.")',
  );
  expect(budget).toContain("## Payments");
  expect(budget).toContain("[2](../src/notes/bank.txt");
  expect(budget).toContain("## Sources");
  // left out by its mask, and off the topic
  expect(budget).not.toContain("9999");
  expect(budget).not.toContain("roof");
  const report = await a.read("about/verification.md");
  expect(report).toContain("Every statement passed the first time.");
  expect(report).toContain("## Check these yourself");
}, 60_000);

test("what no source supports is written again once, then removed", async () => {
  const a = await start();
  model.plant.Budget = [
    { text: "The budget agreed is 1300 euros." },
    { text: "The budget agreed pleased everyone." },
    { text: "The budget agreed is 1200 euros, no reference.", facts: [99] },
    { text: "The budget agreed was good.", facts: [1] },
  ];
  model.plant.Payments = [
    {
      text: "Payments of 800 euros in May June.",
      facts: [1, 2],
      computed: { op: "sum", of: ["300", "500"], result: "800" },
    },
    {
      text: "Payments of 900 euros in May June.",
      facts: [1, 2],
      computed: { op: "sum", of: ["300", "500"], result: "900" },
    },
  ];
  model.again["The budget agreed pleased everyone."] = { text: "The budget is agreed." };
  model.again["The budget agreed was good."] = { text: "The budget agreed was splendid." };
  await a.site();
  const budget = (await a.read("about/budget.md")) ?? "";
  for (const wrong of ["1300", "pleased", "no reference", "good", "splendid", "900"])
    expect(budget, wrong).not.toContain(wrong);
  expect(budget).toContain("The budget is agreed. [1]");
  // the judge knows only the words of the texts: a right total passes the code's check, and is
  // then the judge's to refuse
  const report = (await a.read("about/verification.md")) ?? "";
  expect(report).toContain("1300 does not stand in its sources");
  expect(report).toContain("It names no source.");
  expect(report).toContain("**Rewritten**: The budget agreed pleased everyone.");
  expect(report).toContain("900 is not what its numbers make (800).");
}, 60_000);

test("what leaned on a sentence taken out is written again, or stays as it was", async () => {
  const a = await start();
  const [it, that] = ["It is agreed.", "Agreed is 1200."];
  model.plant.Budget = [{ text: "Budget pleased all." }, { text: it }, { text: that }];
  model.leans = { [it]: "It is the budget", [that]: "the budget" };
  model.again[it] = { text: "The budget is agreed." };
  // no fact says it: what was confirmed stays
  model.again[that] = { text: "The splendid budget is agreed." };
  await a.site();
  const page = await a.read("about/budget.md");
  expect(page).not.toContain("pleased");
  expect(page).toContain("The budget is agreed.");
  expect(page).not.toContain(` ${it}`);
  expect(page).toContain(that);
  expect(page).not.toContain("splendid");
  expect(model.asked.filter((tool) => tool === "leaning Budget")).toHaveLength(1);
  expect(model.told["leaning Budget"]).toContain("Taken out:\n<file>\nBudget pleased all.");
});

test("a sentence that repeats another is written again or left out, and a topic is told what stands before it", async () => {
  const a = await start();
  model.plant.Budget = [
    { text: "The budget is agreed." },
    { text: "The budget, agreed, is." },
    { text: "The agreed budget is." },
  ];
  // one of the two comes back the same
  model.again["The agreed budget is."] = { text: "The budget is agreed." };
  await a.site();
  const budget = (await a.read("about/budget.md")) ?? "";
  expect(budget.match(/The budget is agreed\./g)).toHaveLength(1);
  expect(budget).not.toMatch(/The budget, agreed|The agreed budget/);
  expect(await a.read("about/verification.md")).toContain("It says again what another sentence");
  expect(model.told["section Payments"]).toMatch(
    /just read these[^\n]*\n<file>\n[^<]*The budget is agreed\./,
  );
}, 60_000);

test("two sentences written again as the same one: one of them stays", async () => {
  const a = await start();
  model.plant.Budget = [{ text: "Budget pleased all." }, { text: "Budget pleased everyone." }];
  model.again["Budget pleased all."] = { text: "The budget is agreed." };
  model.again["Budget pleased everyone."] = { text: "The budget is agreed." };
  await a.site();
  const budget = (await a.read("about/budget.md")) ?? "";
  expect(budget.match(/The budget is agreed\./g)).toHaveLength(1);
}, 60_000);

test("of sentences that repeat each other the first stays, whatever the check says of it", async () => {
  const a = await start();
  const [one, two, three] = ["The budget.", "Budget agreed.", "The agreed."];
  model.plant.Budget = [one, two, three].map((text) => ({ text: text as string }));
  // in a row, in a circle, and of one that is not named
  model.repeat = [
    [two as string, one],
    [three as string, two],
    [one as string, three],
    [one as string],
  ];
  await a.site();
  const budget = (await a.read("about/budget.md")) ?? "";
  expect(budget).toContain("The budget. [");
  for (const gone of [two, three]) expect(budget).not.toContain(`${gone} [`);
}, 60_000);

test("nothing changed: nothing is asked twice; one file changed: only its pages", async () => {
  const a = await start();
  await a.site();
  model.asked = [];
  await a.site();
  expect(model.asked).toEqual([]);

  const planning = await a.read("about/planning.md");
  await a.write("src/contract.md", "# Contract\n\nThe budget agreed is 1500 euros.\n");
  await until(async () => (await a.read("about/budget.md"))?.includes("1500"));
  expect(await a.read("about/budget.md")).not.toContain("1200");
  expect(await a.read("about/planning.md")).toBe(planning);
  expect(model.asked.filter((x) => x.startsWith("section"))).toEqual([
    "section Budget",
    "section Payments",
  ]);
}, 60_000);

test("two sites made from everything do not start each other", async () => {
  const every = CONTENTS.replace(/sources:[\s\S]*?---/, 'sources: ["**"]\n---');
  const a = await start(every);
  await a.write("other/contents.md", every);
  await a.site();
  await a.site({ uri: `${ROOT}/other` });
  const jobs = async () => (await a.run(ListJobs)).jobs.length;
  await a.write("src/plan.md", "# Plan\n\nPlanning starts in April.\n");
  for (const site of ["about", "other"])
    await until(async () => (await a.read(`${site}/planning.md`))?.includes("April"));
  await a.rest();
  const before = await jobs();
  // several times the wait before a change is looked at, and the files' rest
  await new Promise((r) => setTimeout(r, 1000));
  expect(await jobs()).toBe(before);
}, 60_000);

test("a site that only marks its pages waits for a person", async () => {
  const a = await start(CONTENTS.replace("---\n# ", "when-files-change: mark\n---\n# "));
  await a.site();
  await a.write("src/plan.md", "# Plan\n\nPlanning starts in April.\n");
  await until(async () => (await a.states())["planning.md"] === "outdated");
  expect(await a.read("about/planning.md")).toContain("March");
  expect((await a.states())["budget.md"]).toBe("current");
  await a.rest();
  await a.site();
  expect(await a.read("about/planning.md")).toContain("April");
}, 60_000);

test("a person's paragraph stays, is checked, and stops the rewriting by itself", async () => {
  const a = await start();
  await a.site();
  const text = (await a.read("about/planning.md")) ?? "";
  const mine = text.replace("## Sources", "## Food\n\nBring cake.\n\n## Sources");
  await a.write("about/planning.md", `${mine}\nCall Anna.\n`);
  expect((await a.states())["planning.md"]).toBe("edited");
  await a.write("src/plan.md", "# Plan\n\nPlanning starts in April.\n");
  await until(async () => (await a.states())["planning.md"] === "outdated");
  expect(await a.read("about/planning.md")).toContain("March");
  await a.rest();
  await a.site();
  const now = (await a.read("about/planning.md")) ?? "";
  expect(now).toContain("April");
  expect(now).toContain("## Food\n\nBring cake.\n\n## Sources");
  expect(now).toMatch(/Call Anna\.\n$/);
  expect(now).not.toContain("March");
  expect(await a.read("about/verification.md")).toContain("Nothing says bring");
  await a.site();
  expect(await a.read("about/planning.md")).toBe(now);
}, 60_000);

test("pages that disagree are told in the report; a topic without facts says so", async () => {
  const a = await start(`${CONTENTS}- [Money](money.md): the budget again\n  - Weather\n`, {
    ...SOURCES,
    "src/money.md": "The money of the budget agreed is 1100 euros.\n",
  });
  model.disagree = [["1200 euros", "1100 euros"]];
  await a.site();
  expect(await a.read("about/money.md")).toContain("*Nothing found in the sources.*");
  const report = (await a.read("about/verification.md")) ?? "";
  expect(report).toContain("They differ");
}, 60_000);

test("a request that fails is tried again; a page that fails keeps what it was", async () => {
  const a = await start();
  await a.site();
  await a.write("about/contents.md", CONTENTS.replace("what was agreed", "what was agreed first"));
  expect((await a.states())["budget.md"]).toBe("outdated");
  model.fails = (tool, user) => tool === "section" && user.includes("Topic: Budget");
  const job = await a.site();
  expect(job.status).toBe("complete");
  expect(await a.states()).toEqual({ "budget.md": "failed", "planning.md": "current" });
  expect(await a.read("about/budget.md")).toContain("1200");
  model.fails = () => false;
  await a.site();
  expect((await a.states())["budget.md"]).toBe("current");
}, 60_000);

test("one page written again with a remark; a second writer is told of the first", async () => {
  const a = await start();
  await a.site();
  let open = () => {};
  model.gate = new Promise<void>((r) => {
    open = r;
  });
  model.asked = [];
  const { job } = await a.run(WriteSite, {
    uri: `${SITE}/planning.md`,
    page: true,
    remark: "Short",
  });
  await expect(a.run(WriteSite, { uri: SITE })).rejects.toThrow(/being written/);
  open();
  await a.ended(job);
  expect(model.asked).toContain("section Planning");
  expect(model.asked.some((x) => x.includes("Budget"))).toBe(false);
}, 60_000);

test("a new site whose contents the model did not propose says so, and leaves nothing", async () => {
  const a = await start();
  model.fails = (tool) => tool === "contents";
  await expect(
    a.run(NewSite, { from: `${ROOT}/src`, name: "Works", write: false }),
  ).rejects.toMatchObject({ code: "unanswered" });
  expect(await a.read("Works/contents.md")).toBeUndefined();
});

test("a new site: its contents proposed from the files, then written", async () => {
  const a = await start("");
  const made = await a.run(NewSite, { from: `${ROOT}/src`, name: "Works", write: true });
  expect(made).toMatchObject({ uri: `${ROOT}/Works/contents.md`, pages: 1, files: 4, unread: [] });
  expect(await a.read("Works/contents.md")).toContain('  - "src/**"');
  await a.ended(made.job);
  expect(await a.read("Works/budget.md")).toContain("1200");
  await expect(a.run(NewSite, { from: `${ROOT}/src`, name: "Works" })).rejects.toThrow(/exists/);
  await expect(
    a.run(NewSite, { from: ROOT, name: "None", sources: ["nowhere/**"] }),
  ).rejects.toThrow(/no file/);
  model.ready = false;
  await expect(a.run(WriteSite, { uri: `${ROOT}/Works` })).rejects.toThrow(/No model/);
}, 60_000);

test("a site in a project whose names an address reads otherwise is written, and follows them", async () => {
  const a = await start("", {});
  const project = "works %231";
  const uri = `${ROOT}/${project}/about`;
  await a.write(`${project}/.project/manifest.json`, JSON.stringify({ name: "Works" }));
  await a.write(`${project}/src/contract%23.md`, SOURCES["src/contract.md"] as string);
  await a.write(`${project}/about/contents.md`, CONTENTS);
  expect(await a.site({ uri })).toMatchObject({ status: "complete" });
  const budget = () => a.read(`${project}/about/budget.md`);
  expect(await budget()).toContain("The budget agreed is 1200 euros.");
  await a.write(
    `${project}/src/contract%23.md`,
    "# Contract\n\nThe budget agreed is 1500 euros.\n",
  );
  await until(async () => (await budget())?.includes("The budget agreed is 1500 euros."));
}, 60_000);
