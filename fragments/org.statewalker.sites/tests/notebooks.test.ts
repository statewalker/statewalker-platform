// A site as a project of notebooks (statewalker/statewalker-root#1181), built by the notebooks'
// builder while it goes on being written from the files of the project around it.

// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the notebooks' own expressions
import { withServer } from "@statewalker/core.sdk";
import notebooksRuntime from "@statewalker/fragment.build-notebooks";
import { server as notebooksServer } from "@statewalker/fragment.build-notebooks/server";
import { ListFiles } from "@statewalker/system.files/api";
import { afterEach, beforeEach, expect, test } from "vitest";
import { BuildSite, ListSites } from "../src/api.js";
import { TIMES } from "../src/sites.js";
import { CONTENTS, ROOT, SITE, SOURCES, setup, until } from "./app.js";
import { model, reset } from "./model.js";

const notebooks = withServer(notebooksRuntime, notebooksServer);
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
  expect(budget).toMatch(/<li id="source-1">/);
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
  await a.site();
  await until(async () => {
    const menu = menuOf(await a.read("about/build/roof.html"));
    return (
      JSON.stringify(menu.slice(0, 3).map(([, title]) => title)) === '["Budget","Roof","My own"]'
    );
  });
  await until(async () => (await a.read("about/build/planning.html")) === undefined);
}, 60_000);

test("a manifest that is no JSON is left to a person; a site is a project of its folder's name", async () => {
  const a = await start();
  await a.write(MANIFEST, "{");
  await expect(a.run(BuildSite, { uri: SITE })).rejects.toThrow(/put right by hand/);
  await expect(a.run(BuildSite, { uri: `${ROOT}/src` })).rejects.toThrow(/is no site/);
  expect(model.asked).toEqual([]);
}, 60_000);
