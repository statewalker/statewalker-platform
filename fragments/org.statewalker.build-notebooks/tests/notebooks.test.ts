// The notebooks builder on the test application (statewalker/statewalker-root#859): Markdown and
// Notebook Kit notebooks become pages that import notebook-kit's runtime and run their cells in
// the browser, path for path in the output folder; their `npm:` imports go to the CDN; an edit
// rebuilds that notebook alone; a cell that does not compile is the notebook's problem, gone when
// fixed; a removed notebook's page goes.

import type { Rendition, View } from "@statewalker/core.sdk";
import { defineFragment, provide } from "@statewalker/core.sdk";
import { declare } from "@statewalker/core.sdk/schema";
import {
  Build,
  type BuildInfo,
  BuildStatus,
  ListProblems,
  type ProjectProblem,
} from "@statewalker/fragment.build/api";
import { FileContent, Picture, ReadFile, StatFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { DEFAULT_RUNTIME, ID } from "../src/api.js";
import { start, until } from "./app.js";

const NB = "resource://w/nb";

const HELLO = `# Hello

Some prose.

\`\`\`js
const x = 1 + 1;
\`\`\`

\`\`\`js
import * as d3 from "npm:d3";
display(d3.sum([x, 3]));
\`\`\`
`;

const KIT = `<!doctype html>
<notebook>
  <title>Kit</title>
  <script type="text/markdown"># From Notebook Kit</script>
  <script type="module">const y = 40 + 2;</script>
</notebook>
`;

async function project(
  manifest: object = { name: "nb", builders: [CDN] },
  extra: Parameters<typeof start>[1] = [],
) {
  const app = await start(["w"], extra);
  const { alice, write } = app;
  await write(alice, `${NB}/.project/manifest.json`, JSON.stringify(manifest));
  await write(alice, `${NB}/hello.md`, HELLO);
  await write(alice, `${NB}/sub/kit.html`, KIT);
  await write(alice, `${NB}/data.csv`, "a,b\n1,2\n");
  return app;
}

/** The builder, for a project whose pages read their packages on the CDN: no network here
 * (tests/packages.test.ts has a site with its packages). */
const CDN = { id: ID, packages: "cdn" };

type App = Awaited<ReturnType<typeof project>>;

const text = async (app: App, uri: string) =>
  (await app.ok<{ text: string }>(app.alice, ReadFile, { uri })).text;
const exists = async (app: App, uri: string) =>
  (await app.ok<{ exists: boolean }>(app.alice, StatFile, { uri })).exists;
const mtime = async (app: App, uri: string) =>
  (await app.ok<{ mtime?: number }>(app.alice, StatFile, { uri })).mtime;
const status = async (app: App) =>
  (await app.ok<{ builds: BuildInfo[] }>(app.alice, BuildStatus, { project: "nb" })).builds[0];

test("Markdown and Notebook Kit notebooks become pages; npm imports go to the CDN; data is copied", async () => {
  const app = await project();
  const { builds } = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: "nb" });
  expect(builds[0]).toEqual(
    expect.objectContaining({ builder: ID, state: "ok", title: "Notebooks" }),
  );
  const page = await text(app, `${NB}/build/hello.html`);
  expect(page).toContain("Some prose.");
  const cells = await text(app, `${NB}/build/hello.html.js`);
  expect(cells).toContain(DEFAULT_RUNTIME);
  expect(cells).toContain("https://esm.sh/d3");
  expect(cells).not.toContain('"npm:d3"');
  const kit = await text(app, `${NB}/build/sub/kit.html`);
  expect(kit).toContain("From Notebook Kit");
  expect(await text(app, `${NB}/build/sub/kit.html.js`)).toContain("40 + 2");
  expect(await text(app, `${NB}/build/data.csv`)).toBe("a,b\n1,2\n");
});

test("the config: another CDN and runtime; a nature for a project with a notebooks folder", async () => {
  const app = await project({
    name: "nb",
    builders: [{ ...CDN, cdn: "https://cdn.example/", runtime: "/rt.js" }],
  });
  await app.ok(app.alice, Build, { project: "nb" });
  const page = await text(app, `${NB}/build/hello.html.js`);
  expect(page).toContain("https://cdn.example/d3");
  expect(page).toContain("/rt.js");
  const other = await project({ name: "nb" });
  await other.write(other.alice, `${NB}/notebooks/one.md`, "# One\n");
  const { builds } = await other.ok<{ builds: BuildInfo[] }>(other.alice, Build, { project: "nb" });
  expect(builds.map((b) => b.builder)).toEqual([ID]);
  expect(await text(other, `${NB}/build/notebooks/one.html`)).toContain("One");
});

test("an edit rebuilds that notebook alone; a cell that does not compile is its problem; a removed notebook's page goes", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "nb" });
  const kit = await mtime(app, `${NB}/build/sub/kit.html`);
  // the same title: another one is in the menu of every page
  await app.write(app.alice, `${NB}/hello.md`, "# Hello\n\nAnother text.\n");
  await until(async () => (await text(app, `${NB}/build/hello.html`)).includes("Another text."));
  expect(await mtime(app, `${NB}/build/sub/kit.html`)).toBe(kit);

  await app.write(app.alice, `${NB}/hello.md`, "# Broken\n\n```js\nconst = ;\n```\n");
  await until(async () => (await status(app))?.state === "failed");
  const { problems } = await app.ok<{ problems: ProjectProblem[] }>(app.alice, ListProblems, {});
  expect(problems).toEqual([
    expect.objectContaining({
      project: NB,
      builder: ID,
      path: "hello.md",
      line: 4,
      severity: "error",
    }),
  ]);
  await app.write(app.alice, `${NB}/hello.md`, "# Fixed\n");
  await until(async () => (await status(app))?.state === "ok");

  await app.ok(
    app.alice,
    { id: "system.files/delete" },
    { uri: `${NB}/sub/kit.html`, confirm: false },
  );
  await until(async () => (await exists(app, `${NB}/build/sub/kit.html`)) === false);
  for (const made of ["js", "js.map"])
    expect(await exists(app, `${NB}/build/sub/kit.html.${made}`)).toBe(false);
});

test("a plain .htm page is copied and removed as itself; a notebook whose page is another file's is a problem", async () => {
  const app = await project();
  await app.write(app.alice, `${NB}/page.md`, "# From Markdown\n");
  await app.write(app.alice, `${NB}/page.htm`, "<p>plain htm</p>\n");
  await app.ok(app.alice, Build, { project: "nb" });
  expect(await text(app, `${NB}/build/page.htm`)).toBe("<p>plain htm</p>\n");
  expect(await text(app, `${NB}/build/page.html`)).toContain("From Markdown");
  // removing the plain page removes its copy, not the notebook's page
  await app.ok(app.alice, { id: "system.files/delete" }, { uri: `${NB}/page.htm`, confirm: false });
  await until(async () => (await exists(app, `${NB}/build/page.htm`)) === false);
  expect(await text(app, `${NB}/build/page.html`)).toContain("From Markdown");

  // an `.html` of its own is its page: the notebook of the same name is a problem, and removing
  // that notebook leaves the page
  await app.write(app.alice, `${NB}/page.html`, "<p>plain html</p>\n");
  await until(async () => (await text(app, `${NB}/build/page.html`)) === "<p>plain html</p>\n");
  await until(async () => (await status(app))?.state === "failed");
  const { problems } = await app.ok<{ problems: ProjectProblem[] }>(app.alice, ListProblems, {});
  expect(problems).toEqual([
    expect.objectContaining({ path: "page.md", message: expect.stringContaining("page.html") }),
  ]);
  await app.ok(app.alice, { id: "system.files/delete" }, { uri: `${NB}/page.md`, confirm: false });
  await until(async () => (await status(app))?.state === "ok");
  expect(await text(app, `${NB}/build/page.html`)).toBe("<p>plain html</p>\n");
});

test("when the file that owns a page goes, the next one's page stays", async () => {
  const app = await project();
  await app.write(app.alice, `${NB}/x.md`, "# From md\n");
  await app.write(app.alice, `${NB}/x.markdown`, "# From markdown\n");
  await app.ok(app.alice, Build, { project: "nb" });
  expect(await text(app, `${NB}/build/x.html`)).toContain("From md");
  await app.ok(app.alice, { id: "system.files/delete" }, { uri: `${NB}/x.md`, confirm: false });
  await until(
    async () =>
      (await exists(app, `${NB}/build/x.html`)) &&
      (await text(app, `${NB}/build/x.html`)).includes("From markdown"),
  );
  await until(async () => (await status(app))?.state === "ok");
  expect(await text(app, `${NB}/build/x.html`)).toContain("From markdown");
});

// The site of the notebooks (statewalker/statewalker-root#1159).

const remove = (app: App, path: string) =>
  app.ok(app.alice, { id: "system.files/delete" }, { uri: `${NB}/${path}`, confirm: false });
const problemsOf = async (app: App) =>
  (await app.ok<{ problems: ProjectProblem[] }>(app.alice, ListProblems, {})).problems;
const menuOf = (page: string) =>
  [
    ...(/<nav class="menu">.*?<\/nav>/s.exec(page)?.[0] ?? "").matchAll(
      /<a href="([^"]*)"(?: aria-current="page")?>([^<]*)</g,
    ),
  ].map((m) => [m[1], m[2]]);

test("every page has the menu of the site: a new notebook comes in, an edit of a text makes one page", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "nb" });
  const hello = `${NB}/build/hello.html`;
  const kit = `${NB}/build/sub/kit.html`;
  expect(menuOf(await text(app, hello))).toEqual([
    ["./hello.html", "Hello"],
    ["./sub/kit.html", "Kit"],
  ]);
  expect(menuOf(await text(app, kit))[0]).toEqual(["../hello.html", "Hello"]);

  await app.write(app.alice, `${NB}/more.md`, "---\ntitle: More & more\n---\n# Heading\n");
  await until(async () => menuOf(await text(app, kit)).length === 3);
  expect(menuOf(await text(app, kit))[1]).toEqual(["../more.html", "More &amp; more"]);
  await until(async () => (await status(app))?.state === "ok");

  const made = await mtime(app, kit);
  await app.write(app.alice, `${NB}/hello.md`, `${HELLO}\nMore text.\n`);
  await until(async () => (await text(app, hello)).includes("More text."));
  await until(async () => (await status(app))?.state === "ok");
  expect(await mtime(app, kit)).toBe(made);

  await remove(app, "more.md");
  await until(async () => menuOf(await text(app, kit)).length === 2);
});

test("the manifest's title and menu", async () => {
  const app = await project({
    name: "nb",
    builders: [
      {
        ...CDN,
        title: "My lab",
        pages: [{ name: "First", path: "sub/kit" }, { name: "All", pages: ["hello.md"] }, "none"],
        exclude: ["/data/", "secret.md"],
      },
    ],
  });
  await app.write(app.alice, `${NB}/data/kept.csv`, "a\n1\n");
  await app.write(app.alice, `${NB}/secret.md`, "# Secret\n");
  await app.ok(app.alice, Build, { project: "nb" });
  for (const left of ["data/kept.csv", "secret.html", "secret.md"])
    expect(await exists(app, `${NB}/build/${left}`), left).toBe(false);
  const page = await text(app, `${NB}/build/hello.html`);
  expect(page).toContain("<title>Hello | My lab</title>");
  expect(page).toContain("<span>All</span>");
  expect(menuOf(page)).toEqual([
    ["./sub/kit.html", "First"],
    ["./hello.html", "Hello"],
  ]);
});

test("a site with no index has one, until a notebook is it", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "nb" });
  const index = `${NB}/build/index.html`;
  expect(await text(app, index)).toContain('<a href="./sub/kit.html">Kit</a>');
  await app.write(
    app.alice,
    `${NB}/index.md`,
    "# Welcome\n\n[Hello](hello.md#x), [out](https://a.b/c.md)\n",
  );
  await until(async () =>
    (await text(app, index)).includes('<h1 id="welcome" data-source-line="1">Welcome</h1>'),
  );
  const page = await text(app, index);
  expect(page).toContain('<a href="hello.html#x">Hello</a>');
  expect(page).toContain('<a href="https://a.b/c.md">out</a>');
  expect(menuOf(page)[0]).toEqual(["./index.html", "Welcome"]);
  await remove(app, "index.md");
  await until(
    async () => (await exists(app, index)) && (await text(app, index)).includes("<h1>nb</h1>"),
  );
});

test("a cell imports the project's modules: they alone are in the site, made again when edited", async () => {
  const app = await project();
  const put = (path: string, source: string) => app.write(app.alice, `${NB}/${path}`, source);
  await put("lib/x.ts", 'import { y } from "./y.js";\nexport const x: number = y + 1;\n');
  await put("lib/y.ts", 'import "npm:d3";\nexport const y = 1;\n');
  await put("weather.json.ts", "export default () => 'secret';\n");
  await put("package.json", "{}");
  await put("sub/use.md", '# Use\n\n```js\nimport { x } from "/lib/x.ts";\nx\n```\n');
  await app.ok(app.alice, Build, { project: "nb" });
  expect((await status(app))?.state).toBe("ok");
  expect(await text(app, `${NB}/build/sub/use.html.js`)).toContain("../lib/x.js");
  const x = await text(app, `${NB}/build/lib/x.js`);
  expect(x).toContain("./y.js");
  expect(x).not.toContain("number");
  expect(await text(app, `${NB}/build/lib/y.js`)).toContain("https://esm.sh/d3");
  for (const not of ["weather.json.ts", "weather.json.js", "package.json", "lib/x.ts"])
    expect(await exists(app, `${NB}/build/${not}`)).toBe(false);

  await put("lib/y.ts", "export const y = 2;\n");
  await until(async () => (await text(app, `${NB}/build/lib/y.js`)).includes("y = 2"));
  await put("lib/y.ts", "export const = 2;\n");
  await until(async () => (await status(app))?.state === "failed");
  expect(await problemsOf(app)).toEqual([expect.objectContaining({ path: "lib/y.ts", line: 1 })]);

  // what nothing imports any more goes
  await put("lib/x.ts", "export const x = 3;\n");
  await until(async () => !(await exists(app, `${NB}/build/lib/y.js`)));
  await until(async () => (await status(app))?.state === "ok");
  await remove(app, "lib/x.ts");
  await until(async () => (await status(app))?.state === "failed");
  expect(await problemsOf(app)).toEqual([
    expect.objectContaining({ path: "sub/use.md", message: expect.stringContaining("/lib/x.ts") }),
  ]);
  expect(await exists(app, `${NB}/build/lib/x.js`)).toBe(false);
});

test("a module that does not compile keeps what its last good code imports", async () => {
  const app = await project();
  const put = (path: string, source: string) => app.write(app.alice, `${NB}/${path}`, source);
  await put("lib/x.ts", 'import { y } from "./y.js";\nexport const x = y;\n');
  await put("lib/y.ts", "export const y = 1;\n");
  await put("use.md", '```js\nimport { x } from "./lib/x.js";\nx\n```\n');
  await app.ok(app.alice, Build, { project: "nb" });
  await put("lib/x.ts", 'import { y } from "./y.js";\nexport const x: number = ;\n');
  await until(async () => (await status(app))?.state === "failed");
  expect(await text(app, `${NB}/build/lib/x.js`)).toContain("./y.js");
  expect(await exists(app, `${NB}/build/lib/y.js`)).toBe(true);
});

test("a module whose source has another extension stays in the site", async () => {
  const app = await project();
  const { alice, write } = app;
  await write(alice, `${NB}/lib/x.tsx`, "export const x = 1;\n");
  await write(alice, `${NB}/use.md`, '```js\nimport { x } from "./lib/x.js";\nx\n```\n');
  await app.ok(alice, Build, { project: "nb" });
  await remove(app, "lib/x.tsx");
  await write(alice, `${NB}/lib/x.js`, "export const x = 2;\n");
  await app.ok(alice, Build, { project: "nb" });
  expect(await text(app, `${NB}/build/lib/x.js`)).toContain("x = 2");
  expect((await status(app))?.state).toBe("ok");
});

test("what a script written in a page imports is in the site", async () => {
  const app = await project();
  const { alice, write } = app;
  const script = (name: string) => `<script type="module">import "./${name}.js"</script>\n`;
  await write(alice, `${NB}/one.ts`, "export const one = 1;\n");
  await write(alice, `${NB}/two.js`, "export const two = 2;\n");
  await write(alice, `${NB}/plain.html`, script("one"));
  await write(alice, `${NB}/note.md`, `# Note\n\n${script("two")}`);
  await app.ok(alice, Build, { project: "nb" });
  for (const name of ["one", "two"]) expect(await exists(app, `${NB}/build/${name}.js`)).toBe(true);
});

test("the site is named as its project, renamed too", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "nb" });
  await app.write(
    app.alice,
    `${NB}/.project/manifest.json`,
    JSON.stringify({ name: "weather", builders: [CDN] }),
  );
  await app.ok(app.alice, Build, { project: "weather" });
  expect(await text(app, `${NB}/build/hello.html`)).toContain("<title>Hello | weather</title>");
});

test("a file that another fragment draws is a picture in the pages, and is copied too", async () => {
  const PLANS = "org.example.plans";
  const Plan = declare(PLANS).adapter<View<Rendition & { body: string }>>("picture");
  const plans = defineFragment({
    id: PLANS,
    title: "Plans",
    contributes: [
      provide(Plan, {
        level: "resource",
        extensions: [".plan"],
        view: Picture,
        create: (resource) => ({
          open: async () => {
            const text = await resource.require(FileContent).text();
            if (!text) throw new Error("Nothing in it");
            return { mime: "image/svg+xml", body: `<svg><title>${text}</title></svg>` };
          },
        }),
      }),
    ],
  });
  const app = await project(undefined, [plans]);
  const { alice, write } = app;
  await write(alice, `${NB}/a/house one.plan`, "a house");
  const places = "![](<house one.plan>) ![](house%20one.plan#x) ![](https://x.example/a.plan)";
  await write(alice, `${NB}/a/plan.md`, `# Plan\n\n${places}\n`);
  await app.ok(alice, Build, { project: "nb" });
  const page = await text(app, `${NB}/build/a/plan.html`);
  expect([...page.matchAll(/<img src="([^"]*)"/g)].map(([, src]) => src)).toEqual([
    "house%20one.plan.svg",
    "house%20one.plan.svg",
    "https://x.example/a.plan",
  ]);
  expect(await text(app, `${NB}/build/a/house one.plan.svg`)).toContain("a house");
  expect(await text(app, `${NB}/build/a/house one.plan`)).toBe("a house");

  // one that can't be drawn is a problem of its own; the rest of the site stands
  await write(alice, `${NB}/a/house one.plan`, "");
  await app.ok(alice, Build, { project: "nb" });
  const { problems } = await app.ok<{ problems: ProjectProblem[] }>(alice, ListProblems, {
    project: "nb",
  });
  expect(problems.map((p) => [p.path, p.message])).toEqual([
    ["a/house one.plan", "It can't be drawn: Nothing in it"],
  ]);
});
