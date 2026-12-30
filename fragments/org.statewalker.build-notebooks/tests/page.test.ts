// A notebook's page (statewalker/statewalker-root#1159): which blocks are cells, the expressions of
// the prose, what a block says of itself, the outline, and an error's line.

// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the notebooks' own expressions
import { expect, test } from "vitest";
import { pageOf } from "../src/page.js";
import { siteOf } from "../src/site.js";

const URLS = { cdn: "https://cdn/", runtime: "/runtime.js" };
const SITE = siteOf("lab", {}, []);
const make = (text: string, path = "a.md") => pageOf(path, text, URLS, SITE);
const cells = (page = "") => [...page.matchAll(/^define\(/gm)].length;
const block = (info: string, code: string) => `\`\`\`${info}\n${code}\n\`\`\`\n`;

test("an expression in the prose is a cell in its place; in code, or escaped, it is text", () => {
  const { page = "", problems } = make(
    "# Sum ${x}\n\nIt is ${x * 2}, **${html`<b>${x}</b>`}**, `${no}` and \\${no}.\n\n~~~\n${no}\n~~~\n",
  );
  expect(problems).toEqual([]);
  expect(cells(page)).toBe(3);
  expect(page).toContain(
    'It is <span id="cell-2"></span>, <strong><span id="cell-3"></span></strong>',
  );
  expect(page).toContain("<code>${no}</code> and ${no}.");
  expect(page).toContain('"inputs":["x"]');
  expect(page).toContain('<h1 id="sum">');
});

test("run=false shows the code and never runs it; echo shows it with its result; samples stay", () => {
  const { page = "" } = make(
    [
      block("js run=false", "const never = 1 < 2;"),
      block("js echo", "const shown = 2;"),
      block("typescript", "const sample = 3;"),
      block("javascript cell", "const marked = 4;"),
      block("python", "sample = 5"),
    ].join("\n"),
  );
  expect(cells(page)).toBe(2);
  expect(page).toContain('<pre><code class="language-js">const never = 1 &lt; 2;</code></pre>');
  expect(page).toContain(
    '<div class="cell" id="cell-1"></div>\n<pre><code class="language-js">const shown',
  );
  expect(page).toContain('<code class="language-typescript">const sample');
  expect(page.match(/const marked/g)).toHaveLength(1);
});

test("tex, dot and mermaid blocks are drawn by notebook-kit's library", () => {
  const { page = "", problems } = make(
    `${block("tex", "\\frac{a}{b}")}\n${block("dot", "digraph { a -> b }")}\n${block("mermaid", "graph LR; a-->b")}`,
  );
  expect(problems).toEqual([]);
  expect(page).toContain("tex.block`\\frac{a}{b}`");
  expect(page).toContain("dot`digraph");
  expect(page).toContain("mermaid`graph");
});

test("viewof and mutable of an ojs cell give their values", () => {
  const { page = "", problems } = make(
    `${block("ojs", "viewof k = Inputs.range([0, 9])")}\n${block("ojs", "mutable n = 1")}`,
  );
  expect(problems).toEqual([]);
  expect(page).toMatch(/"output":"viewof\$k".*"autoview":true/);
  expect(page).toMatch(/"output":"initial n".*"automutable":true/);
});

test("a jsx cell takes React from the CDN", () => {
  const { page = "" } = make(block("jsx", "display(<b>1</b>);"));
  for (const module of ["react", "react/jsx-runtime", "react-dom/client"])
    expect(page).toContain(`import("https://cdn/${module}")`);
});

test("an error is told at its line, in a cell and in the prose, and the rest of the page is made", () => {
  const { page = "", problems } = make(
    `---\ntitle: T\n---\n# A\n\n${block("js", "const ok = 1;\nconst = 2;")}\nA ${"${x +}"} b\n\n${block("js", "const b = 1;")}`,
  );
  expect(problems.map(({ line }) => line)).toEqual([8, 11]);
  expect(cells(page)).toBe(1);
  expect(page).toContain('<div class="cell-error">');
  expect(page).toContain("<title>T | lab</title>");
});

test("the outline names the page's sections; two of one name have their own ids", () => {
  const { page = "" } = make("# A\n\n## One `x`\n\n### Two\n\n## Two\n");
  expect(page).toContain('<a href="#one-x">One <code>x</code></a>');
  expect(page).toContain('<li class="deeper"><a href="#two">');
  expect(page).toContain('<h2 id="two-2">');
});

test("a cell can't close the page's script, and a title can't open a tag", () => {
  const { page = "" } = make(
    `# <img src=x>\n\n${block("js", 'const s = "</script><b>";')}`,
    "x.md",
  );
  expect(page.match(/<\/script>/g)).toHaveLength(1);
  expect(page).toContain("<title>&lt;img src=x&gt; | lab</title>");
});

test("the styles: notebook-kit's for a light and a dark page, or the manifest's alone", () => {
  const { page = "" } = make("# A\n");
  expect(page).toContain("https://cdn/@observablehq/notebook-kit@2.12.0/dist/src/styles/index.css");
  expect(page).toContain('media="(prefers-color-scheme: dark)"');
  const own = pageOf("a.md", "# A\n", { ...URLS, styles: "/my.css" }, SITE).page ?? "";
  expect(own.match(/<link [^>]*>/g)).toEqual(['<link rel="stylesheet" href="/my.css">']);
});

test("an html cell holds templates in its expressions, and a mark in its text", () => {
  const { page = "", problems } = make(
    block("html cell", "<ul>${[1, 2].map((d) => html`<li>${d}</li>`)}</ul> a ` mark"),
  );
  expect(problems).toEqual([]);
  expect(page).toContain("html`<li>${d}</li>`");
  expect(page).toContain("a \\` mark");
});
