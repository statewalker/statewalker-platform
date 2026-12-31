// A repository of code: what is read of it with no model, and the contents proposed from that.

import { beforeEach, expect, test } from "vitest";
import { NewSite } from "../src/api.js";
import { parseContents, writeContents } from "../src/contents.js";
import { manifestOf, type Read, repositoryOf, steeringOf, told } from "../src/repository.js";
import { ROOT, setup } from "./app.js";
import { model, reset } from "./model.js";

beforeEach(reset);

/** Files given as their sections: what stands before the first symbol, then each symbol. */
const passages = (files: Record<string, Record<string, string>>): Read[] =>
  Object.entries(files).flatMap(([path, sections]) =>
    Object.entries(sections).map(([section, text]) => ({
      path,
      piece: { section, title: section === "p1" ? "" : section, text, part: 0 },
    })),
  );
const text = (read: readonly Read[]) => async (path: string) =>
  read
    .filter((r) => r.path === path)
    .map((r) => r.piece.text)
    .join("\n");
const mapOf = async (files: Record<string, Record<string, string>>) => {
  const read = passages(files);
  return repositoryOf(read, text(read));
};

test("packages by their manifests: what each is for, declares and imports", async () => {
  const map = await mapOf({
    "repo/packages/core/package.json": { p1: '{"name":"@x/core","description":"Adds numbers."}' },
    "repo/packages/core/README.md": {
      a: "# Core\n\n[![ci](b.svg)](x)\n\nThe [sums](s.md) of all.",
    },
    "repo/packages/core/src/zero.ts": {
      hidden: "const hidden = 0;",
      zero: "export const zero = 0;",
    },
    "repo/packages/core/src/index.ts": { sum: "export function sum() {}" },
    "repo/packages/app/package.json": { p1: '{"name":"@x/app"}' },
    "repo/packages/app/src/main.ts": {
      p1: 'import { sum } from "@x/core/index";\nimport { page } from "../../ui/page.js";',
      run: "export const run = 1;",
    },
    "repo/packages/app/tests/run.test.ts": {
      p1: 'import x from "@x/none";',
      no: "export const no = 1;",
    },
    "repo/packages/ui/package.json": { p1: "{}" },
    "repo/packages/ui/page.tsx": { page: "export const page = 1;" },
    "repo/docs/why.md": { why: "# Why" },
  });
  expect(map?.root).toBe("repo");
  expect(map?.documents).toEqual([{ path: "repo/docs/why.md", headings: ["why"] }]);
  const part = (name: string) => map?.parts.find((p) => p.name === name);
  expect(part("@x/core")).toMatchObject({
    description: "Adds numbers.",
    readme: "The sums of all.",
    files: 2,
    declares: ["sum", "zero"],
    uses: [],
  });
  expect(part("@x/app")).toMatchObject({
    files: 2,
    declares: ["run"],
    uses: ["repo/packages/core", "repo/packages/ui"],
  });
  const lines = told(map as NonNullable<typeof map>).join("\n");
  expect(lines).toContain("imports: @x/core, ui");
});

test("folders are the parts of a repository of one package, in other languages too", async () => {
  const python = await mapOf({
    "pyproject.toml": { p1: '[project]\nname = "shop"\n\n[tool.x]\nname = "other"' },
    "src/shop/__init__.py": { p1: "" },
    "src/shop/orders/total.py": {
      p1: "from shop.prices.tax import vat",
      total: "def total(): ...",
    },
    "src/shop/prices/tax.py": { vat: "def vat(): ...", _own: "def _own(): ..." },
  });
  expect(python?.parts.map((p) => [p.name, p.declares, p.uses])).toEqual([
    ["shop", [], []],
    ["orders", ["total"], ["src/shop/prices"]],
    ["prices", ["vat"], []],
  ]);
  const go = await mapOf({
    "go.mod": { p1: "module github.com/a/shop\n" },
    "cmd/main.go": {
      p1: 'import (\n\t"fmt"\n\t"github.com/a/shop/store"\n)',
      main: "func main() {}",
    },
    "store/store.go": { Open: "func Open() {}" },
  });
  expect(go?.parts.find((p) => p.path === "cmd")?.uses).toEqual(["store"]);
});

test("a hostile file takes no more time than another", async () => {
  const started = Date.now();
  const map = await mapOf({
    "setup.py": { p1: "x" },
    "b.py": { p1: `import ${"a.".repeat(990)}a\n`.repeat(20) },
    "README.md": { p1: "<".repeat(100_000) },
    "java/pom.xml": { p1: `${"<build>".repeat(50_000)}<artifactId>x</artifactId>` },
    "java/A.java": { A: "class A {}" },
  });
  expect(map?.parts.length).toBeGreaterThan(1);
  expect(Date.now() - started).toBeLessThan(2000);
  const pom =
    "<parent><artifactId>up</artifactId></parent><artifactId>own</artifactId><build><artifactId>no</artifactId></build>";
  expect(manifestOf("pom.xml", pom)).toEqual({ name: "own" });
});

test("documents are no repository, with a script beside them", async () => {
  const notes = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`notes/${n}.md`, { a: "x" }]));
  const beside = { "package.json": { p1: "{}" }, "build.js": { p1: "x" } };
  expect(await mapOf({ ...notes, ...beside })).toBeUndefined();
  expect(
    await mapOf({ "a.md": { a: "x" }, "b.md": { a: "x" }, "c.py": { f: "def f(): ..." } }),
  ).toBe(undefined);
  expect(manifestOf("package.json", "{ broken")).toEqual({});
});

test("the file that steers DeepWiki steers the contents; one that is broken says nothing", () => {
  expect(steeringOf("{")).toBeUndefined();
  expect(steeringOf('{"pages":[3,{}],"repo_notes":"x"}')).toBeUndefined();
  expect(
    steeringOf(
      JSON.stringify({
        repo_notes: [{ content: "Say more of sums" }],
        pages: [
          { title: "Sums", purpose: "How to add", page_notes: [{ content: "With zero" }] },
          { title: "Zero", purpose: "", parent: "Sums" },
        ],
      }),
    ),
  ).toEqual({
    notes: ["Say more of sums"],
    pages: [
      { title: "Sums", description: "How to add With zero" },
      { title: "Zero", description: "", under: "Sums" },
    ],
  });
});

test("pages stand below others, and each once", () => {
  const written = writeContents(
    "Shop",
    ["**"],
    [
      { title: "Zero", under: "Sums" },
      { title: "Sums", sections: [{ title: "Adding" }] },
      { title: "Lost", under: "Nowhere" },
      { title: "One", under: "Two" },
      { title: "Two", under: "One" },
    ],
  );
  expect(written.split("\n").filter((l) => l.includes("- ") && !l.includes('"'))).toEqual([
    "- [Sums](sums.md)",
    "  - Adding",
    "  - [Zero](zero.md)",
    "- [Lost](lost.md)",
    "- [One](one.md)",
    "  - [Two](two.md)",
  ]);
  expect(parseContents(written).pages).toHaveLength(5);
});

test("a new site of a repository: its pages are those its file asks for", async () => {
  const a = await setup("", {
    "shop/package.json": '{ "name": "shop", "description": "Sells." }',
    "shop/src/sum.ts": "export function sum() {\n  return 1;\n}\n",
    "shop/.devin/wiki.json": JSON.stringify({
      repo_notes: [{ content: "Mind the sums" }],
      pages: [
        { title: "Budget", purpose: "What is spent" },
        { title: "Sums", purpose: "How to add", parent: "Budget" },
      ],
    }),
  });
  let user = "";
  model.fails = (tool, asked) => {
    if (tool === "contents") user = asked;
    return false;
  };
  await a.run(NewSite, { from: `${ROOT}/shop`, name: "Works", write: false });
  expect(user).toContain("Mind the sums");
  expect(user).toContain("declares: sum");
  expect(await a.read("Works/contents.md")).toContain(
    "- [Budget](budget.md): What is spent\n  - Payments: What was paid\n  - [Sums](sums.md): How to add\n",
  );
  // an agent from outside sees the structure and the pages with the commands there are
  const tools = ((await a.app.call("tools")) as { name: string }[]).map((t) => t.name);
  for (const name of ["org_statewalker_sites__list", "org_statewalker_sites__status"])
    expect(tools).toContain(name);
  expect(tools).toContain("system_files__read");
});
