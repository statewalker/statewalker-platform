// Measuring what a site uses of its files, on files whose facts are counted by hand: src/contract.md
// has one of the budget and one of no topic (the roof), src/notes/bank.txt two of the payments,
// src/plan.md one of the planning. Four are of the site's topics.

import { Subscriber } from "@statewalker/core.host/testing";
import { FileActionsFor } from "@statewalker/system.files/api";
import { type JobInfo, ListJobs } from "@statewalker/system.jobs/api";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { beforeEach, expect, test } from "vitest";
import { AddFacts, MeasureSite, WriteSite } from "../src/api.js";
import { percent, sharesOf } from "../src/coverage.js";
import { TIMES } from "../src/sites.js";
import { type Json, ROOT, SITE, SOURCES, setup, until } from "./app.js";
import { model, reset } from "./model.js";

beforeEach(reset);

const REPORT = "about/coverage-report.md";
type App = Awaited<ReturnType<typeof setup>>;

const tabs = new WeakMap<App, Subscriber>();
/** Alice's Measure, answered in its dialog. */
async function measure(a: App, choice = "ok") {
  const tab = tabs.get(a) ?? new Subscriber("alice", await a.app.connect());
  if (!tabs.has(a)) await a.run(ShowWorkbench);
  tabs.set(a, tab);
  const id = dialogsView("alice");
  const dialog = () => (tab.model(id) as Json)?.dialog;
  const asked = a.run(MeasureSite, { uri: SITE });
  await tab.until(() => dialog()?.title === "Measure “About the works”?");
  const { message } = dialog();
  await tab.act(id, "answer", { id: dialog().id, choice, values: {} });
  const answer = await asked;
  return { message, answer, job: answer.job && (await a.ended(answer.job)) };
}
/** A figure's row of the report. */
const row = (report: string | undefined, name: string) =>
  report?.split("\n").find((line) => line.startsWith(`| ${name} |`));

test("the figures match a count by hand, and each fact left out is listed", async () => {
  const a = await setup();
  model.omit = ["June"];
  await a.site();
  const { message, job } = await measure(a);
  expect(message).toContain("Files: 3.");
  expect(job).toMatchObject({ status: "complete", title: "Measure About the works" });
  const report = await a.read(REPORT);
  expect(row(report, "Precision")).toContain("| 100% | 3 of the site's 3 statements");
  expect(row(report, "Recall")).toContain("| 75% | 3 of the files' 4 facts");
  expect(row(report, "F1")).toContain("| 86% |");
  expect(report).toContain(
    "### [Budget](budget.md): Payments\n\n- [ ] Payments of 500 euros in June. ([src/notes/bank.txt](../src/notes/bank.txt))",
  );
  // of no topic: told, not counted
  expect(report).toMatch(/- \*\*roof\*\* \(1\)\n {2}- The roof is red\./);
  // left out by its mask
  expect(report).not.toContain("9999");
  expect(report).not.toContain("Not measured");
}, 60_000);

test("nothing changed: nothing is asked twice; one file changed: only it is read", async () => {
  const a = await setup();
  await a.site();
  await measure(a);
  expect(row(await a.read(REPORT), "Recall")).toContain("| 100% | 4 of");
  model.asked = [];
  await measure(a);
  expect(model.asked).toEqual([]);

  await a.write(
    "about/contents.md",
    `${await a.read("about/contents.md")}`.replace("---\n#", "when-files-change: mark\n---\n#"),
  );
  await a.write("src/plan.md", "# Plan\n\nPlanning starts in March.\nPlanning ends in May.\n");
  await measure(a);
  expect(model.asked.filter((t) => t === "everything")).toHaveLength(1);
  expect(row(await a.read(REPORT), "Recall")).toContain("| 80% | 4 of the files' 5 facts");
}, 60_000);

test("a fact ticked is not needed; the others are added to their pages when asked", async () => {
  const a = await setup();
  model.omit = ["June", "March"];
  await a.site();
  await measure(a);
  const report = (await a.read(REPORT)) ?? "";
  expect(row(report, "Recall")).toContain("| 50% |");
  await a.write(REPORT, report.replace("- [ ] Planning starts", "- [x] Planning starts"));
  const budget = await a.read("about/planning.md");

  expect(await a.ended((await a.run(AddFacts, { uri: SITE })).job)).toMatchObject({
    status: "complete",
  });
  expect(await a.read("about/budget.md")).toContain("Payments of 500 euros in June. [");
  expect(await a.read("about/planning.md")).toBe(budget);
  // the report knows its pages changed, before they are measured again
  expect(await a.read(REPORT)).toContain("Not measured");
  await measure(a);
  const after = await a.read(REPORT);
  expect(row(after, "Recall")).toContain("| 100% | 3 of the files' 3 facts");
  expect(after).toMatch(/## Ticked as not needed\n\n- \[x\] Planning starts in March\./);
  await expect(a.run(AddFacts, { uri: SITE })).rejects.toThrow("No fact can be added");
  // no longer ticked: counted again
  await a.write(REPORT, (after ?? "").replace("- [x] Planning", "- [ ] Planning"));
  await measure(a);
  expect(row(await a.read(REPORT), "Recall")).toContain("| 75% |");
}, 60_000);

test("what a person wrote counts: a fact it says is in the site, a claim without a source is not supported", async () => {
  const a = await setup();
  model.omit = ["June"];
  await a.site();
  const planning = await a.read("about/planning.md");
  await a.write(
    "about/planning.md",
    `${planning}\nPayments of 500 euros in June.\n\nEverybody is delighted.\n`,
  );
  await measure(a);
  const report = await a.read(REPORT);
  expect(row(report, "Recall")).toContain("| 100% |");
  expect(row(report, "Precision")).toContain("4 of the site's 5 statements");
  expect(report).toMatch(
    /Statements the files do not support\n\n- \[Planning\]\(planning\.md\): Everybody/,
  );
}, 60_000);

test("a file hidden from a reader is not read, and goes from the report at the next writing", async () => {
  const a = await setup();
  await a.app.call("share", "carol", "viewer");
  model.omit = ["June"];
  await a.site();
  await measure(a);
  expect(await a.read(REPORT)).toContain("bank.txt");
  await a.app.call("setRules", [{ path: `${ROOT}/src/notes`, mode: "hidden", user: "carol" }]);
  await a.site();
  expect(await a.read(REPORT)).not.toMatch(/bank|June/);
  expect(await a.read("about/.site/coverage.json")).not.toMatch(/bank|June/);
  await measure(a);
  expect(await a.read(REPORT)).not.toMatch(/bank|June/);
  expect(row(await a.read(REPORT), "Recall")).toContain("2 of the files' 2 facts");
}, 60_000);

test("a model that goes away stops it, and the next one goes on from there", async () => {
  const a = await setup();
  await a.site();
  model.fails = (tool) => tool === "said";
  const { job } = await measure(a);
  expect(job).toMatchObject({ status: "errored" });
  expect(await a.read(REPORT)).toContain(
    "Not measured, because it changed since or got no answer: 4.",
  );
  model.fails = () => false;
  model.asked = [];
  await measure(a);
  expect(model.asked).toEqual(["said"]);
  expect(await a.read(REPORT)).not.toContain("Not measured");
}, 60_000);

test("it is offered once a page is written, to those who may write; one job at a time", async () => {
  const a = await setup();
  await a.app.call("share", "carol", "viewer");
  const offered = async (user: string, uri: string) =>
    ((await a.app.runAs(user, FileActionsFor, { uris: [uri] })) as Json).actions.map(
      (x: Json) => x.title,
    );
  expect(await offered("alice", SITE)).toEqual([
    "Read as a Website",
    "Write the Site",
    "Edit the Contents",
  ]);
  await a.site();
  expect(await offered("alice", SITE)).toEqual([
    "Read as a Website",
    "Write the Site",
    "Edit the Contents",
    "Measure What It Uses of Its Files…",
    "Check Its Health",
  ]);
  expect((await measure(a, "cancel")).answer).toEqual({ cancelled: true });
  let open = () => {};
  model.gate = new Promise((resolve) => {
    open = resolve;
  });
  const measuring = measure(a);
  await expect.poll(() => offered("alice", SITE)).toEqual(["Read as a Website", "Stop Measuring"]);
  await expect(a.run(WriteSite, { uri: SITE })).rejects.toThrow("written already");
  open();
  await measuring;
  expect(await offered("alice", `${ROOT}/${REPORT}`)).toEqual([
    "Add the Facts Left Out",
    "Measure What It Uses of Its Files…",
  ]);
  expect(await offered("carol", `${ROOT}/${REPORT}`)).toEqual([]);
}, 60_000);

test("measuring takes the place of an update that waits, which still comes after", async () => {
  const times = { ...TIMES };
  // five minutes of rest: two seconds here
  Object.assign(TIMES, { minute: 400, look: 20 });
  try {
    const a = await setup();
    await a.site();
    await a.write("src/plan.md", "# Plan\n\nPlanning starts in April.\n");
    await until(async () =>
      (await a.run(ListJobs)).jobs.some((j: JobInfo) => j.ended === undefined),
    );
    expect((await measure(a)).job).toMatchObject({ status: "complete" });
    await until(async () => (await a.read("about/planning.md"))?.includes("April"));
  } finally {
    Object.assign(TIMES, times);
  }
}, 60_000);

test("facts are not given to a page a person wrote, nor kept once hidden", async () => {
  const a = await setup();
  await a.app.call("share", "carol", "viewer");
  await a.write("about/budget.md", "# Budget\n\nMy own page.\n");
  await a.site();
  await measure(a);
  const report = (await a.read(REPORT)) ?? "";
  expect(report).toContain("- [ ] Payments of 500 euros in June.");
  await expect(a.run(AddFacts, { uri: SITE })).rejects.toThrow("No fact can be added");
  expect(await a.read("about/budget.md")).toBe("# Budget\n\nMy own page.\n");
  expect(await a.read("about/.site/state.json")).not.toContain("Payments");
}, 60_000);

test("evidence of a file hidden since is forgotten, also of a page the run did not write", async () => {
  const a = await setup();
  await a.app.call("share", "carol", "viewer");
  await a.site();
  await a.app.call("setRules", [{ path: `${ROOT}/src/notes`, mode: "hidden", user: "carol" }]);
  // only another page is written
  await a.site({ uri: `${SITE}/planning.md`, page: true });
  const state = JSON.parse((await a.read("about/.site/state.json")) ?? "");
  expect(JSON.stringify(state.pages["budget.md"].facts)).not.toMatch(/bank|June/);
  expect((await a.states())["budget.md"]).toBe("outdated");
  await a.app.call("setRules", []);
  await a.site();
  expect(await a.read("about/budget.md")).toContain("500 euros in June");
}, 60_000);

test("a fact the writer left out again can be asked for again", async () => {
  const a = await setup();
  Object.assign(model, { omit: ["June"], deaf: true });
  await a.site();
  await measure(a);
  const add = async () => a.ended((await a.run(AddFacts, { uri: SITE })).job);
  await add();
  await measure(a);
  expect(row(await a.read(REPORT), "Recall")).toContain("| 75% |");
  model.deaf = false;
  await add();
  expect(await a.read("about/budget.md")).toContain("500 euros in June");
}, 60_000);

test("a topic with many facts keeps those it says, and gets the others", async () => {
  const payments = Array.from({ length: 130 }, (_, i) => `Payments of ${i + 1000} euros came.`);
  const a = await setup(undefined, { "src/bank.txt": `${payments.join("\n")}\n` });
  await a.site();
  await measure(a);
  const said = ((await a.read("about/budget.md")) ?? "").match(/Payments of \d+ euros came\. \[/g);
  expect(said?.length).toBeLessThan(130);
  await a.ended((await a.run(AddFacts, { uri: SITE })).job);
  const page = await a.read("about/budget.md");
  for (const s of said ?? []) expect(page).toContain(s);
  await measure(a);
  expect(row(await a.read(REPORT), "Recall")).toContain("| 100% | 130 of");
}, 60_000);

test("a subject named after a hidden file's fact goes with it", async () => {
  const a = await setup(undefined, { ...SOURCES, "src/tiles.md": "One roof leaks.\n" });
  await a.app.call("share", "carol", "viewer");
  await a.site();
  await measure(a);
  expect(await a.read(REPORT)).toContain("**roof** (2)");
  await a.app.call("setRules", [{ path: `${ROOT}/src/tiles.md`, mode: "hidden", user: "carol" }]);
  await a.site();
  expect(await a.read(REPORT)).not.toContain("**roof**");
  await measure(a);
  expect(await a.read(REPORT)).toContain("**roof** (1)");
}, 60_000);

test("an answer cut off is none: its passage is told as not measured, the others are read", async () => {
  const a = await setup();
  await a.site();
  model.cut = (tool, user) => tool === "everything" && user.includes("Planning starts");
  expect((await measure(a)).job).toMatchObject({ status: "complete" });
  const report = await a.read(REPORT);
  expect(report).toContain("got no answer: 1.");
  expect(row(report, "Recall")).toContain("3 of the files' 3 facts");
  model.cut = () => false;
  await measure(a);
  expect(row(await a.read(REPORT), "Recall")).toContain("4 of the files' 4 facts");
}, 60_000);

test("a page whose text was cut off stays as it was, and is told as failed", async () => {
  const a = await setup();
  await a.site();
  const before = await a.read("about/budget.md");
  model.cut = (tool) => tool === "section";
  await a.site({ uri: `${SITE}/budget.md`, page: true });
  expect(await a.read("about/budget.md")).toBe(before);
  expect((await a.states())["budget.md"]).toBe("failed");
}, 60_000);

test("the shares: a harmonic mean, and all is said only of all", () => {
  const of = (supported: number, bad: number, used: number, left: number) =>
    sharesOf({
      supported,
      unsupported: Array(bad).fill({}),
      used,
      left: Array(left).fill({}),
      skipped: [],
      others: [],
      unmeasured: 0,
    });
  const { precision, recall, f1 } = of(160, 0, 150, 50);
  expect([precision, recall, f1].map((s) => percent(s as number))).toEqual([100, 75, 86]);
  expect(percent(of(0, 0, 999, 1).recall as number)).toBe(99);
  expect(percent(of(0, 0, 1, 999).recall as number)).toBe(1);
  expect(of(0, 0, 0, 0)).toEqual({});
  expect(of(0, 3, 0, 3).f1).toBe(0);
});
