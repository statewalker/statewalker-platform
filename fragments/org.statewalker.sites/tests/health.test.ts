// What keeps a site: topics proposed for files that came since, a log of what was done and by
// whom, and a check of its health whose proposals wait for a person, or their agent.

import { Subscriber } from "@statewalker/core.host/testing";
import { asAgent, withConnections, withinFiles } from "@statewalker/core.sdk/access/tokens";
import { FileActionsFor } from "@statewalker/system.files/api";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { beforeEach, expect, test } from "vitest";
import { alsoLine, pagesLinked, withAlso } from "../src/also.js";
import {
  AddPage,
  CheckSite,
  DecideProposals,
  ListSites,
  NewSite,
  SiteStatus,
  WriteSite,
} from "../src/api.js";
import { parseContents } from "../src/contents.js";
import { ticksIn } from "../src/health-report.js";
import { filesNamed, unnamed } from "../src/log.js";
import { TIMES } from "../src/sites.js";
import { CONTENTS, type Json, ROOT, SITE, SOURCES, setup } from "./app.js";
import { model, reset } from "./model.js";

beforeEach(reset);

const REPORT = "about/_health.md";
const LOG = "about/_log.md";
type App = Awaited<ReturnType<typeof setup>>;

const check = async (a: App) => a.ended((await a.run(CheckSite, { uri: SITE })).job);
const proposals = async (a: App): Promise<Json[]> =>
  (await a.run(SiteStatus, { uri: SITE })).proposals;
/** The lines of the log, without their times. */
const log = async (a: App) =>
  [...((await a.read(LOG)) ?? "").matchAll(/^- \d{4}-\d\d-\d\d \d\d:\d\d UTC, (.*)$/gm)].map(
    (m) => m[1],
  );

const GARDEN = { title: "Garden", description: "What is planted" };

test("a new file that fits no topic proposes one; accepted, its page is written; the log tells it", async () => {
  const a = await setup();
  await a.site();
  // the files it was made with are not new
  expect(model.asked).not.toContain("place");
  expect(await proposals(a)).toEqual([]);

  model.places = { "src/garden.md": GARDEN };
  await a.write("src/garden.md", "# Trees\n\nThe garden has ten apple trees.\n");
  await a.site();
  expect(model.asked.filter((t) => t === "place")).toHaveLength(1);
  const contents = await a.read("about/contents.md");
  expect(contents).not.toContain("Garden");
  const [topic, ...others] = await proposals(a);
  expect(others).toEqual([]);
  expect(topic).toMatchObject({
    kind: "topic",
    text: "Add a page “Garden”: What is planted",
  });
  expect(await a.read(REPORT)).toContain(
    "- [ ] Add a page “Garden”: What is planted  \n  Files: [src/garden.md](../src/garden.md)",
  );
  // asked once
  await a.site();
  expect(model.asked.filter((t) => t === "place")).toHaveLength(1);

  // by an agent, whose name in the log says nothing of its conversation's connections
  const token = asAgent((await a.app.host.login("alice")) as string, "assistant");
  const decided = await a.app.host.fetch(
    new Request("http://local/api/runtime/run", {
      method: "POST",
      headers: { authorization: `Bearer ${withConnections(token, ["shop"])}` },
      body: JSON.stringify({
        name: a.app.runtime,
        args: [DecideProposals.id, { uri: SITE, accept: [topic.id] }],
      }),
    }),
  );
  await a.ended(((await decided.json()) as { value: { job: string } }).value.job);
  expect(await a.read("about/contents.md")).toBe(
    `${contents}- [Garden](garden.md): What is planted\n`,
  );
  expect(await a.read("about/garden.md")).toContain("The garden has ten apple trees. [1]");
  expect(await proposals(a)).toEqual([]);
  expect(await log(a)).toEqual([
    "alice: Files read for the first time (3): [src/contract.md](../src/contract.md), [src/notes/bank.txt](../src/notes/bank.txt), [src/plan.md](../src/plan.md). Pages written (2): [Budget](budget.md), [Planning](planning.md).",
    "alice: Files read for the first time (1): [src/garden.md](../src/garden.md).",
    "assistant for alice: Topics added: [Garden](garden.md).",
    "assistant for alice: Pages written (1): [Garden](garden.md).",
  ]);
}, 60_000);

test("an agent that files of the project are closed to has no site written from them", async () => {
  const a = await setup();
  const agent = asAgent((await a.app.host.login("alice")) as string, "assistant");
  const held = withinFiles(agent, ["**", "!notes/src/notes"]);
  const call = async (token: string, command: { id: string }, input: object) => {
    const res = await a.app.host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: a.app.runtime, args: [command.id, input] }),
      }),
    );
    return { status: res.status, ...((await res.json()) as Json) };
  };
  for (const [command, input] of [
    [WriteSite, { uri: SITE }],
    [CheckSite, { uri: SITE }],
    [DecideProposals, { uri: SITE, accept: [] }],
    [NewSite, { from: `${ROOT}/src`, name: "pay", sources: ["src/notes/**"] }],
  ] as const)
    expect([command.id, (await call(held, command, input)).status]).toEqual([command.id, 403]);
  expect(model.asked).toEqual([]);
  const { value } = await call(agent, WriteSite, { uri: SITE });
  expect((await a.ended(value.job)).error).toBeUndefined();
  expect(await a.read("about/budget.md")).toContain("300 euros");
}, 60_000);

test("files that change start it too, and what is refused is not proposed again", async () => {
  const { minute, look } = TIMES;
  Object.assign(TIMES, { minute: 1, look: 1 });
  try {
    const a = await setup();
    await a.site();
    model.places = { "src/garden.md": GARDEN, "src/trees.md": GARDEN };
    await a.write("src/garden.md", "The garden has ten apple trees.\n");
    await expect.poll(() => proposals(a), { timeout: 20_000 }).toHaveLength(1);
    await a.rest();
    expect((await log(a)).at(-1)).toMatch(/^the site itself: Files read for the first time \(1\)/);
    const [{ id }] = (await proposals(a)) as [Json];
    expect(await a.run(DecideProposals, { uri: SITE, refuse: [id] })).toEqual({});
    await a.write("src/trees.md", "The garden has two pear trees.\n");
    await expect.poll(() => log(a), { timeout: 20_000 }).toHaveLength(4);
    await a.rest();
    await check(a);
    expect(await proposals(a)).toEqual([]);
    expect(await a.read("about/contents.md")).not.toContain("Garden");
    await expect(a.run(DecideProposals, { uri: SITE, accept: [id] })).rejects.toThrow(
      "is no proposal",
    );
  } finally {
    Object.assign(TIMES, { minute, look });
  }
}, 60_000);

const TWO = `---
sources:
  - src/**
---
# About the works

- [Payments](payments.md)
- [Bank](bank.md)
- [Planning](planning.md)
`;
const BANK = {
  "src/a.md": "Payments of 300 euros in May went out.\nPayments of 500 euros in June went out.\n",
  "src/b.md": "The bank sent payments of 300 euros in May.\n",
  "src/plan.md": SOURCES["src/plan.md"],
};

test("pages about the same things are linked once it is agreed; a person's text stays", async () => {
  const a = await setup(TWO, BANK);
  await a.site();
  model.related = [["Bank", "Payments"]];
  expect(await check(a)).toMatchObject({ status: "complete", title: "Check About the works" });
  const report = (await a.read(REPORT)) ?? "";
  expect(report).toContain(
    "- [ ] Link [Bank](bank.md) and [Payments](payments.md): Both tell of the payments",
  );
  expect(report).toContain("## Pages no other page leads to\n\n- [Planning](planning.md)\n");
  // nothing changed: nothing is asked again
  model.asked = [];
  await check(a);
  expect(model.asked).toEqual([]);

  const bank = await a.read("about/bank.md");
  await a.write("about/payments.md", `${await a.read("about/payments.md")}\nMine.\n`);
  const [link] = (await proposals(a)) as [Json];
  // no page is to be written: no job
  expect(await a.run(DecideProposals, { uri: SITE, accept: [link.id] })).toEqual({});
  expect(await a.read("about/bank.md")).toBe(
    bank?.replace("## Sources", "See also: [Payments](payments.md)\n\n## Sources"),
  );
  expect(await a.read("about/payments.md")).toMatch(
    /See also: \[Bank\]\(bank\.md\)\n\n## Sources[\s\S]*Mine\./,
  );
  expect(model.asked).toEqual([]);
  const { "bank.md": state } = await a.states();
  expect(state).toBe("current");

  // it follows the title of the page it leads to, and is once on a page that is written again
  await a.write("about/contents.md", TWO.replace("[Bank]", "[The bank]"));
  await a.site();
  await a.site({ uri: `${SITE}/payments.md`, page: true });
  const payments = (await a.read("about/payments.md")) ?? "";
  expect(payments.match(/See also: .*/g)).toEqual(["See also: [The bank](bank.md)"]);
  expect(payments).toContain("Mine.");
  // the line is no paragraph of theirs
  expect(await a.read("about/verification.md")).not.toContain("See also");
  await check(a);
  expect(await proposals(a)).toEqual([]);
}, 60_000);

test("a newer file that contradicts a statement: accepted, the page says what holds now", async () => {
  const a = await setup();
  await a.site();
  const old = "The budget agreed is 1200 euros.";
  await new Promise((r) => setTimeout(r, 20));
  await a.write("src/amendment.md", "Since May, what is agreed in euros is a budget of 1500.\n");
  model.newer = {
    [old]: {
      statement: "Agreed is a budget of 1500 euros.",
      quote: "what is agreed in euros is a budget of 1500",
    },
  };
  await check(a);
  const [claim, ...others] = (await proposals(a)) as [Json];
  expect(others).toEqual([]);
  expect(claim.text).toBe(
    "Write Budget again: “The budget agreed is 1200 euros.” becomes “Agreed is a budget of 1500 euros.”",
  );
  expect(await a.read(REPORT)).toContain(
    "  Agreed anew  \n  [src/amendment.md](../src/amendment.md): “what is agreed in euros is a budget of 1500”",
  );
  expect(await a.read("about/budget.md")).toContain("1200");
  const { job } = await a.run(DecideProposals, { uri: SITE, accept: [claim.id] });
  expect(await a.ended(job)).toMatchObject({ status: "complete" });
  const budget = await a.read("about/budget.md");
  expect(budget).toMatch(/is a budget of 1500.* \[1\]/);
  expect(budget).not.toContain("1200");
}, 60_000);

test("words the newer file does not hold, a number of the model's own, an older file: no proposal", async () => {
  const a = await setup();
  await a.site();
  const old = "The budget agreed is 1200 euros.";
  await a.write("src/amendment.md", "Since May, what is agreed in euros is a budget of 1500.\n");
  for (const now of [
    { statement: "The budget agreed is 1500 euros.", quote: "The budget is 1500 euros" },
    { statement: "The budget agreed is 1700 euros.", quote: "a budget of 1500" },
    { statement: "The roof has a budget of 1500.", quote: "a budget of 1500" },
  ]) {
    model.newer = { [old]: now };
    await a.run(DecideProposals, { uri: SITE, refuse: [] });
    await check(a);
    expect(await proposals(a)).toEqual([]);
    await a.write("src/amendment.md", "Since June, what is agreed in euros: a budget of 1500.\n");
  }
  // what the statement rests on is the newest now
  await new Promise((r) => setTimeout(r, 20));
  await a.write("src/contract.md", SOURCES["src/contract.md"]);
  await a.write("src/other.md", "");
  model.asked = [];
  await check(a);
  expect(model.asked).not.toContain("outdated");
}, 60_000);

test("a person ticks in the report, and agrees in a dialog; the others may be dropped", async () => {
  const a = await setup(TWO, { ...BANK, "src/garden.md": "Ten apple trees.\n" });
  await a.site();
  model.places = { "src/garden.md": GARDEN };
  model.related = [["Bank", "Payments"]];
  const tab = new Subscriber("alice", await a.app.connect());
  await a.run(ShowWorkbench);
  const id = dialogsView("alice");
  const dialog = () => (tab.model(id) as Json)?.dialog;
  await expect(a.run(DecideProposals, { uri: SITE })).rejects.toThrow("Nothing is proposed");
  await check(a);
  await a.write(REPORT, ((await a.read(REPORT)) ?? "").replace("- [ ] Link", "- [x] Link"));
  const { actions } = await a.run(FileActionsFor, { uris: [`${ROOT}/${REPORT}`] });
  expect(actions.map((x: Json) => x.title)).toEqual(
    expect.arrayContaining(["Do What Is Ticked…", "Check Again"]),
  );
  const asked = a.run(DecideProposals, { uri: `${ROOT}/${REPORT}` });
  await tab.until(() => dialog()?.title === "Do what is ticked for About the works?");
  expect(dialog().message).toBe("Ticked: 1. Not ticked: 1.");
  expect(dialog().choices.map((c: Json) => c.label)).toEqual([
    "Do Them",
    "Do Them, Drop the Others",
    "Cancel",
  ]);
  await tab.act(id, "answer", { id: dialog().id, choice: "drop", values: {} });
  expect(await asked).toEqual({});
  expect(await a.read("about/bank.md")).toContain("See also: [Payments](payments.md)");
  expect(await a.read(REPORT)).toContain("Nothing to propose.");
  expect((await log(a)).at(-1)).toBe(
    "alice: Pages linked: [Bank](bank.md), [Payments](payments.md). Proposals refused: 1.",
  );
}, 60_000);

test("a file hidden from a reader goes from the proposals and the log; a reader decides nothing", async () => {
  const a = await setup();
  await a.app.call("share", "carol", "viewer");
  await a.site();
  model.places = { "src/notes/secret.md": { title: "Merger", description: "What is planned" } };
  await a.write("src/notes/secret.md", "We merge.\n");
  await check(a);
  await a.site();
  const [{ id }] = (await proposals(a)) as [Json];
  expect(await a.read(LOG)).toContain("secret.md");
  for (const [command, args] of [
    [CheckSite, { uri: SITE }],
    [DecideProposals, { uri: SITE, accept: [id] }],
  ] as const)
    await expect(a.app.runAs("carol", command, args)).rejects.toThrow();
  await a.app.call("setRules", [{ path: `${ROOT}/src/notes`, mode: "hidden", user: "carol" }]);
  expect((await a.app.runAs("carol", SiteStatus, { uri: SITE })).proposals).toEqual([]);
  // one page written alone does as well
  await a.site({ uri: `${SITE}/planning.md`, page: true });
  for (const file of [REPORT, LOG, "about/.site/health.json"])
    expect(await a.read(file), file).not.toMatch(/secret|Merger|bank/);
  expect(await a.read(LOG)).toContain("a file no longer read");
}, 60_000);

test("a check is stopped by a model that is away, and tells where it stands", async () => {
  const a = await setup(TWO, BANK);
  await a.site();
  let open = () => {};
  model.gate = new Promise((r) => {
    open = r as () => void;
  });
  const { job } = await a.run(CheckSite, { uri: SITE });
  await expect
    .poll(async () => (await a.run(ListSites)).sites[0].state, { timeout: 10_000 })
    .toBe("checking");
  await expect(a.run(CheckSite, { uri: SITE })).rejects.toThrow("already");
  model.fails = () => true;
  open();
  expect(await a.ended(job)).toMatchObject({ status: "errored" });
  expect((await log(a)).at(-1)).toBe("alice: Not finished: The model is away");
  expect(await a.states()).toMatchObject({ "bank.md": "current" });
}, 60_000);

test("a request that failed is made at the next writing", async () => {
  const a = await setup();
  await a.site();
  model.places = { "src/garden.md": GARDEN };
  await a.write("src/garden.md", "Ten apple trees.\n");
  model.fails = (tool) => tool === "place";
  await a.site();
  expect(await proposals(a)).toEqual([]);
  model.fails = () => false;
  await a.site();
  expect(await proposals(a)).toHaveLength(1);
  expect((await log(a)).filter((l) => l?.includes("garden.md"))).toHaveLength(1);
}, 60_000);

test("a person's files are left alone, a page called Health report too", async () => {
  const a = await setup(
    `${CONTENTS}- [Health report](health-report.md)\n- [Site log](site-log.md)\n`,
  );
  for (const file of [REPORT, LOG, "about/health-report.md", "about/site-log.md"])
    await a.write(file, "My own long text.\n");
  await a.site();
  await check(a);
  for (const file of [REPORT, LOG, "about/health-report.md", "about/site-log.md"])
    expect(await a.read(file), file).toBe("My own long text.\n");
  expect((await a.run(SiteStatus, { uri: SITE })).problems).toEqual([]);
}, 60_000);

test("a name goes from the log wherever the site was; a long line is read at once", () => {
  const say = () => "a file no longer read";
  const at = (folder: string) => filesNamed(folder, ["src/a](1)_x.md", "src/b.md"]);
  const line = `- when, alice: ${at("docs/about")}. Pages: [A](a.md) \\[x](../y.md\n`;
  expect(unnamed(line, ["src/b.md"], say)).toBe(
    line.replace(at("docs/about").split(", ")[0] as string, "a file no longer read"),
  );
  expect(unnamed(line, ["src/b.md", "src/a](1)_x.md"], say)).toBe(line);
  const now = { contents: parseContents(""), say };
  const started = performance.now();
  ticksIn(`- [x] ${" ".repeat(300_000)}a\n`, now, []);
  for (const marks of ["\\[", "](", "](../", "[a](../x)"]) unnamed(marks.repeat(100_000), [], say);
  expect(performance.now() - started).toBeLessThan(2000);
});

test("a page that is kept is in the log", async () => {
  const a = await setup();
  await a.site();
  await a.run(AddPage, {
    uri: SITE,
    title: "Roof",
    text: "It is red [1].",
    sources: [{ uri: `${ROOT}/src/contract.md`, words: "The roof is red" }],
  });
  expect((await log(a)).at(-1)).toBe("alice: Page kept: [Roof](roof.md).");
}, 60_000);

test("the line that leads to other pages: put, changed, taken out", () => {
  const contents = parseContents("---\nsources: [x]\n---\n# S\n\n- [A](a.md)\n- [B b](b%20b.md)\n");
  const words = (pages: string) => `See also: ${pages}`;
  const line = alsoLine(["b b.md", "gone.md"], contents, words);
  expect(line).toBe("See also: [B b](b%20b.md)");
  expect(alsoLine(["b b.md"], contents, words, new Set(["b b.md"]))).toBe("");
  const page = "# A\r\n\r\nText.\r\n\r\n## Sources\r\n\r\n1. x\r\n";
  const next = withAlso(page, undefined, line, "Sources");
  expect(next).toBe(`# A\r\n\r\nText.\r\n\r\n${line}\r\n\r\n## Sources\r\n\r\n1. x\r\n`);
  expect(withAlso(next, line, "", "Sources")).toBe(page);
  expect(withAlso("# A\n\nText.\n", undefined, line, "Sources")).toBe(`# A\n\nText.\n\n${line}\n`);
  expect(pagesLinked(next)).toEqual(new Set(["b b.md"]));
  expect(pagesLinked("[1](../src/a.md) [x](https://e.org/b.md) [y](c.md#d)")).toEqual(
    new Set(["c.md"]),
  );
});
