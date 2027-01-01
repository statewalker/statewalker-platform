// A site as a project of notebooks (statewalker/statewalker-root#1181), built by the notebooks'
// builder while it goes on being written from the files of the project around it.

// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the notebooks' own expressions
import { withServer } from "@statewalker/core.sdk";
import { Delete, ListFiles } from "@statewalker/system.files/api";
import { afterEach, beforeEach, expect, test } from "vitest";
import { AddPage, BuildSite, ListSites } from "../src/api.js";
import { blockHashes } from "../src/page.js";
import { TIMES } from "../src/sites.js";
import { hashOf } from "../src/words.js";
import { CONTENTS, ROOT, SITE, SOURCES, setup, until } from "./app.js";
import { model, reset } from "./model.js";

// By its path as the test runs: as a dependency it would close a circle (src/notebooks.ts), and the
// build would write its types beside its sources.
const ofNotebooks = (file: string) =>
  import(new URL(`../../org.statewalker.build-notebooks/src/${file}`, import.meta.url).href);
const notebooks: ReturnType<typeof withServer> = withServer(
  (await ofNotebooks("index.ts")).default,
  (await ofNotebooks("server.ts")).server,
);
const MANIFEST = "about/.project/manifest.json";
// pages name their packages at the CDN: no build asks the network
const AT_CDN = JSON.stringify({
  name: "about",
  builders: [{ id: "org.statewalker.build-notebooks", packages: "cdn" }],
});

let app: Awaited<ReturnType<typeof setup>> | undefined;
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
async function start(sources: Record<string, string> = SOURCES) {
  app = await setup(CONTENTS, sources, [notebooks]);
  return app;
}
const menuOf = (page = "") =>
  [...page.matchAll(/<li><a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((m) => [m[1], m[2]]);

test("a written site is built with its menu, its citations and nothing of its workshop", async () => {
  const a = await start({
    ...SOURCES,
    "src/price.md": "The budget is ${fetch('https://evil.example')} euros.\n",
  });
  await a.write(MANIFEST, AT_CDN);
  await a.site();
  expect(await a.run(BuildSite, { uri: `${SITE}/contents.md` })).toEqual({
    project: SITE,
    ok: true,
  });
  const budget = (await a.read("about/build/budget.html")) ?? "";
  expect(budget).toContain("<title>Budget | About the works</title>");
  expect(menuOf(budget).slice(0, 2)).toEqual([
    ["./budget.html", "Budget"],
    ["./planning.html", "Planning"],
  ]);
  expect(budget).toContain('<a href="#source-1" title="The budget agreed is 1200 euros."');
  expect(budget).toMatch(/<li id="source-1"[ >]/);
  expect(budget).not.toContain("../src/");
  // the words of a file are never code
  expect(budget).toContain("The budget is ${fetch('https://evil.example')} euros.");
  expect(await a.read("about/build/budget.html.js")).toBeUndefined();

  const { entries } = await a.run(ListFiles, { uri: `${SITE}/build` });
  const names = entries.map((e: { name: string }) => e.name);
  expect(names).toEqual(expect.arrayContaining(["budget.html", "index.html", "planning.html"]));
  for (const own of ["contents", "verification", "coverage-report"])
    expect(names.filter((n: string) => n.startsWith(own))).toEqual([]);
}, 60_000);

test("a site that is a project is written, listed and followed as before", async () => {
  const a = await start();
  await a.write(MANIFEST, AT_CDN);
  await a.run(BuildSite, { uri: SITE });
  await a.site();
  expect(await a.states()).toEqual({ "budget.md": "current", "planning.md": "current" });
  expect((await a.run(ListSites)).sites).toMatchObject([
    { uri: SITE, title: "About the works", state: "current", pages: 2 },
  ]);
  expect(await a.read("about/budget.md")).toContain("[1](../src/contract.md");

  // its pages are no source of another site of the project around it
  await a.write(
    "other/contents.md",
    '---\nsources:\n  - "**"\n---\n# Other\n\n- [Budget](budget.md)\n',
  );
  await a.run({ id: "org.statewalker.sites/write" }, { uri: `${ROOT}/other` });
  await a.rest();
  expect(await a.read("other/budget.md")).not.toContain("../about/");

  // a file changes, and with it its page and what is built of it
  await a.write("src/contract.md", "# Contract\n\nThe budget agreed is 1500 euros.\n");
  await until(async () => (await a.read("about/build/budget.html"))?.includes("1500 euros"));

  // so does the menu, with a page of the contents, and a person's own notebook beside them
  await a.write("about/own.md", "# My own\n\n```js\n1 + 1\n```\n");
  await a.write("src/roof.md", "The roof is green.\n");
  await a.write(
    "about/contents.md",
    CONTENTS.replace("- [Planning](planning.md)", "- [Roof](roof.md)"),
  );
  // the site may be following the change before by itself
  await until(() =>
    a.site().catch((e: Error) => {
      if (/being written already/.test(e.message)) return false;
      throw e;
    }),
  );
  await until(async () => {
    const menu = menuOf(await a.read("about/build/roof.html"));
    return (
      JSON.stringify(menu.slice(0, 3).map(([, title]) => title)) === '["Budget","Roof","My own"]'
    );
  });
  await until(async () => (await a.read("about/build/planning.html")) === undefined);
}, 60_000);

test("a site in a project is told to be put beside it, and nothing is written", async () => {
  const a = await start();
  await a.write(".project/manifest.json", '{"name":"works"}');
  await expect(a.run(BuildSite, { uri: SITE })).rejects.toThrow(/a project holds no other/);
  expect(await a.read("about/.project/manifest.json")).toBeUndefined();
}, 60_000);

test("a manifest that is no JSON is left to a person; a site is a project of its folder's name", async () => {
  const a = await start();
  await a.write(MANIFEST, "{");
  await expect(a.run(BuildSite, { uri: SITE })).rejects.toThrow(/put right by hand/);
  await expect(a.run(BuildSite, { uri: `${ROOT}/src` })).rejects.toThrow(/is no site/);
  expect(model.asked).toEqual([]);
}, 60_000);

test("no words of a file are code, whatever marks stand around them", async () => {
  const evil = "The budget mark is `~~~ ${fetch('https://evil.example')}` here.";
  const a = await start({ ...SOURCES, "src/price.md": `${evil}\n` });
  await a.write(MANIFEST, AT_CDN);
  await a.site();
  await a.run(AddPage, {
    uri: SITE,
    title: "Kept ${fetch(1)}",
    text: "~~~ said ~~~ ${fetch(2)} `${fetch(3)}` [1]",
    sources: [{ uri: `${ROOT}/src/price.md`, words: evil }],
  });
  await a.run(BuildSite, { uri: SITE });
  const { entries } = await a.run(ListFiles, { uri: `${SITE}/build` });
  const names = entries.map((e: { name: string }) => e.name);
  expect(names).toContain("budget.html");
  expect(names.filter((n: string) => n.startsWith("kept"))).toHaveLength(1);
  expect(names.filter((n: string) => n.endsWith(".html.js"))).toEqual([]);
  // read as it was written
  expect(await a.read("about/build/budget.html")).toContain("${fetch('https://evil.example')}");
}, 60_000);

test("a page written before is made without code as its site is built; a person's cells stay", async () => {
  const a = await start({ ...SOURCES, "src/price.md": "The budget is ${fetch('x')} euros.\n" });
  await a.write(MANIFEST, AT_CDN);
  await a.site();
  // as the runtime wrote it then, with a paragraph a person added since
  const now = (await a.read("about/budget.md")) ?? "";
  expect(now).toContain("$&#123;fetch('x')}");
  const then = now.replaceAll("&#123;", "{");
  const state = JSON.parse((await a.read("about/.site/state.json")) ?? "");
  const { saved } = state.pages["budget.md"];
  saved.hash = hashOf(then);
  saved.blocks = blockHashes(then, saved.sources);
  const mine =
    "\nMine: ${1 + 1} \n\n```js\nconst label = `total ${1 + 1}`; \n\t// ${label}\t\ndisplay(label);\n```\n";
  await a.write("about/budget.md", then + mine);
  await a.write("about/.site/state.json", JSON.stringify(state));
  await a.run(BuildSite, { uri: SITE });
  const page = (await a.read("about/budget.md")) ?? "";
  expect(page).toBe(now + mine);
  const code = (await a.read("about/build/budget.html.js")) ?? "";
  expect(code).toContain("1 + 1");
  expect(code).not.toContain("fetch('x')");
}, 60_000);

const TABLES = {
  ...SOURCES,
  "src/payments.csv":
    "month;amount;account\nMay;300,5;secret-1\nJune;500;secret-2\nJuly;200;secret-3\n",
  "src/budget.json": '[{"year":2025,"budget":900},{"year":2026,"budget":1200}]',
};
const bars = { kind: "bar", x: "month", y: "amount", title: "amount by month" };

test("a page of a notebook site gets the charts its tables hold, checked by code", async () => {
  const a = await start(TABLES);
  // no chart where nothing builds it
  model.charts = { Budget: [{ table: 1, topic: 1, ...bars }] };
  await a.site();
  expect(model.asked.filter((x) => x.startsWith("charts"))).toEqual([]);
  expect(await a.read("about/budget.md")).not.toContain("```");

  await a.write(MANIFEST, AT_CDN);
  await a.run(BuildSite, { uri: SITE });
  const tableOf = (path: string) => {
    const told = model.told["charts "] ?? "";
    return [...told.matchAll(/^Table (\d+)\n<file path="([^"]*)"/gm)].find(
      (m) => m[2] === path,
    )?.[1];
  };
  await a.site();
  // written before, it is looked at once, and nothing of its text is written again
  expect(model.asked.filter((x) => x.startsWith("charts"))).toHaveLength(1);
  const payments = Number(tableOf("src/payments.csv"));
  const budget = Number(tableOf("src/budget.json"));
  expect([payments, budget].sort()).toEqual([1, 2]);
  model.charts = {
    Budget: [
      { table: payments, topic: 2, ...bars },
      { table: budget, topic: 1, kind: "line", x: "year", y: "budget", title: "It will triple" },
      { table: payments, topic: 1, kind: "bar", x: "month", y: "price", title: "Prices" },
    ],
  };
  await a.site({ uri: `${SITE}/budget.md`, page: true });
  const page = (await a.read("about/budget.md")) ?? "";
  expect(page).toContain('FileAttachment("data/payments.csv")');
  expect(page.indexOf("data/payments.csv")).toBeGreaterThan(page.indexOf("## Payments"));
  expect(page).toContain("*Data: [src/payments.csv](../src/payments.csv)*");
  // a title that claims more than its table
  expect(page).toContain('title: "budget by year"');
  expect(page).not.toContain("triple");
  // of a table, what is drawn, as the page reads it
  expect(await a.read("about/data/payments.csv")).toBe(
    "month,amount\nMay,300.5\nJune,500\nJuly,200\n",
  );
  const report = await a.read("about/verification.md");
  expect(report).toContain("- **Removed**: Prices");
  expect(report).toContain("no column “price”");

  // one that a person changed is theirs, and is not drawn beside it
  await a.write("about/budget.md", page.replace('title: "amount by month"', 'title: "Mine"'));
  await a.site({ uri: `${SITE}/budget.md`, page: true });
  const mine = (await a.read("about/budget.md")) ?? "";
  expect(mine.match(/data\/payments\.csv/g)).toHaveLength(1);
  expect(mine).toContain('title: "Mine"');
  expect(mine).toContain('title: "budget by year"');
  expect(await a.read("about/verification.md")).not.toContain("FileAttachment");

  // a person's own notebook beside the pages reads the copy: it loses nothing
  await a.write(
    "about/more/own.md",
    '```js\nFileAttachment("../data/budget.csv").csv().then((t) => t.map((r) => r.year))\n```\n',
  );
  await a.write(
    "about/budget.md",
    mine.replace(/```js\nFileAttachment\("data\/budget[\s\S]*?```\n/, ""),
  );
  await a.site();
  expect(await a.read("about/budget.md")).not.toContain("data/budget.csv");
  expect(await a.read("about/data/budget.csv")).toBe("year,budget\n2025,900\n2026,1200\n");

  // the copy follows its table, and goes with it
  await a.write("src/payments.csv", "month,amount\nMay,1\nJune,2\n");
  await until(
    async () => (await a.read("about/data/payments.csv")) === "month,amount\nMay,1\nJune,2\n",
  );
  await a.run(Delete, { uri: `${ROOT}/src/payments.csv`, confirm: false });
  await until(async () => (await a.read("about/data/payments.csv")) === undefined);
  expect(await a.read("about/data/budget.csv")).toBe("year,budget\n2025,900\n2026,1200\n");
}, 90_000);
