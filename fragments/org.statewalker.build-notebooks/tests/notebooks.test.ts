// The notebooks builder on the test application (statewalker/statewalker-root#859): Markdown and
// Notebook Kit notebooks become pages that import notebook-kit's runtime and run their cells in
// the browser, path for path in the output folder; their `npm:` imports go to the CDN; an edit
// rebuilds that notebook alone; a cell that does not compile is the notebook's problem, gone when
// fixed; a removed notebook's page goes.

import {
  Build,
  type BuildInfo,
  BuildStatus,
  ListProblems,
  type ProjectProblem,
} from "@statewalker/fragment.build/api";
import { ReadFile, StatFile } from "@statewalker/system.files/api";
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

async function project(manifest: object = { name: "nb", builders: [ID] }) {
  const app = await start(["w"]);
  const { alice, write } = app;
  await write(alice, `${NB}/.project/manifest.json`, JSON.stringify(manifest));
  await write(alice, `${NB}/hello.md`, HELLO);
  await write(alice, `${NB}/sub/kit.html`, KIT);
  await write(alice, `${NB}/data.csv`, "a,b\n1,2\n");
  return app;
}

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
  expect(page).toContain(DEFAULT_RUNTIME);
  expect(page).toContain("Some prose.");
  expect(page).toContain("https://esm.sh/d3");
  expect(page).not.toContain('"npm:d3"');
  const kit = await text(app, `${NB}/build/sub/kit.html`);
  expect(kit).toContain("From Notebook Kit");
  expect(kit).toContain("40 + 2");
  expect(await text(app, `${NB}/build/data.csv`)).toBe("a,b\n1,2\n");
});

test("the config: another CDN and runtime; a nature for a project with a notebooks folder", async () => {
  const app = await project({
    name: "nb",
    builders: [{ id: ID, cdn: "https://cdn.example/", runtime: "/rt.js" }],
  });
  await app.ok(app.alice, Build, { project: "nb" });
  const page = await text(app, `${NB}/build/hello.html`);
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
  await app.write(app.alice, `${NB}/hello.md`, "# Hello again\n");
  await until(async () => (await text(app, `${NB}/build/hello.html`)).includes("Hello again"));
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
