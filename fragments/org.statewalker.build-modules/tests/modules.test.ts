// The client modules on the test application (statewalker/statewalker-root#859): a web page's
// sources become ES modules a browser loads, path for path (a relative import of a `.ts` file
// pointed at its `.js`, a package at the CDN), other files copied; an edit transforms that file
// alone; a syntax error is the file's problem, gone when fixed; a removed file's output goes.

import {
  Build,
  type BuildInfo,
  BuildStatus,
  ListProblems,
  type ProjectProblem,
} from "@statewalker/fragment.build/api";
import { ReadFile, StatFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { ID } from "../src/api.js";
import { start, until } from "./app.js";

const SITE = "resource://w/web";

async function project(manifest: object = { name: "web" }) {
  const app = await start(["w"]);
  const { alice, write } = app;
  await write(alice, `${SITE}/.project/manifest.json`, JSON.stringify(manifest));
  await write(
    alice,
    `${SITE}/index.html`,
    '<!doctype html><script type="module" src="./src/main.js"></script>\n',
  );
  await write(
    alice,
    `${SITE}/src/main.tsx`,
    'import { h } from "./h.ts";\nimport { format } from "date-fns";\nconst el: string = <b>hi</b>;\nexport default h(el, format);\n',
  );
  await write(
    alice,
    `${SITE}/src/h.ts`,
    "export const h = (x: unknown, f: unknown): unknown[] => [x, f];\n",
  );
  await write(alice, `${SITE}/style.css`, "b { color: red }\n");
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
  (await app.ok<{ builds: BuildInfo[] }>(app.alice, BuildStatus, { project: "web" })).builds[0];

test("a web page has the nature: its modules transformed, path for path, its other files copied", async () => {
  const app = await project();
  const { builds } = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: "web" });
  expect(builds[0]).toEqual(
    expect.objectContaining({ builder: ID, state: "ok", title: "Client modules" }),
  );
  const main = await text(app, `${SITE}/build/src/main.js`);
  expect(main).toContain('from "./h.js"');
  expect(main).toContain('from "https://esm.sh/date-fns"');
  expect(main).toContain("react/jsx-dev-runtime");
  expect(main).not.toContain(": string");
  expect(await text(app, `${SITE}/build/src/h.js`)).toContain("export const h = (x, f) => [x, f]");
  // each module names its source map, which a debugger reads: line for line, the source inside
  expect(main).toContain("//# sourceMappingURL=main.js.map");
  const map = JSON.parse(await text(app, `${SITE}/build/src/main.js.map`));
  expect(map.sources).toEqual(["main.tsx"]);
  expect(map.sourcesContent).toEqual([await text(app, `${SITE}/src/main.tsx`)]);
  const lineOf = (of: string) => (code: string) =>
    code.split("\n").findIndex((line) => line.includes(of));
  for (const of of ["format", "hi", "export default"])
    expect(lineOf(of)(main)).toBe(lineOf(of)(map.sourcesContent[0]));
  expect(await text(app, `${SITE}/build/index.html`)).toContain("./src/main.js");
  expect(await text(app, `${SITE}/build/style.css`)).toBe("b { color: red }\n");
});

test("the manifest's config: packages left bare for an import map, production JSX", async () => {
  const app = await project({ name: "web", builders: [{ id: ID, cdn: false, production: true }] });
  await app.ok(app.alice, Build, { project: "web" });
  const main = await text(app, `${SITE}/build/src/main.js`);
  expect(main).toContain('from "date-fns"');
  expect(main).toContain("react/jsx-runtime");
  // for production, no source goes to the output
  expect(main).not.toContain("sourceMappingURL");
  expect(await exists(app, `${SITE}/build/src/main.js.map`)).toBe(false);
});

test("pages in a folder of their own: only it is built, at the output's root", async () => {
  const app = await project({ name: "web", builders: [{ id: ID, root: "client" }] });
  await app.write(app.alice, `${SITE}/client/index.html`, "<p>hi</p>\n");
  await app.write(app.alice, `${SITE}/client/lib/a.ts`, "export const a: number = 1;\n");
  await app.ok(app.alice, Build, { project: "web" });
  expect(await text(app, `${SITE}/build/index.html`)).toBe("<p>hi</p>\n");
  expect(await text(app, `${SITE}/build/lib/a.js`)).toContain("export const a = 1;");
  // the map names the source from where the module is
  expect(JSON.parse(await text(app, `${SITE}/build/lib/a.js.map`)).sources).toEqual([
    "../../client/lib/a.ts",
  ]);
  for (const none of ["src/main.js", "client/index.html", "style.css"])
    expect(await exists(app, `${SITE}/build/${none}`)).toBe(false);
});

test("an edit transforms that file alone; a syntax error is its problem; a removed file's output goes", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "web" });
  const h = await mtime(app, `${SITE}/build/src/h.js`);
  await app.write(app.alice, `${SITE}/src/main.tsx`, 'export default "v2";\n');
  await until(async () => (await text(app, `${SITE}/build/src/main.js`)).includes("v2"));
  expect(await mtime(app, `${SITE}/build/src/h.js`)).toBe(h);

  await app.write(app.alice, `${SITE}/src/h.ts`, "export const h = (x: unknown =>;\n");
  await until(async () => (await status(app))?.state === "failed");
  const { problems } = await app.ok<{ problems: ProjectProblem[] }>(app.alice, ListProblems, {});
  expect(problems).toEqual([
    expect.objectContaining({
      project: SITE,
      builder: ID,
      path: "src/h.ts",
      line: 1,
      severity: "error",
    }),
  ]);
  await app.write(app.alice, `${SITE}/src/h.ts`, "export const h = 1;\n");
  await until(async () => (await status(app))?.state === "ok");

  await app.ok(
    app.alice,
    { id: "system.files/delete" },
    { uri: `${SITE}/style.css`, confirm: false },
  );
  await until(async () => (await exists(app, `${SITE}/build/style.css`)) === false);

  await app.ok(
    app.alice,
    { id: "system.files/delete" },
    { uri: `${SITE}/src/h.ts`, confirm: false },
  );
  await until(async () => (await exists(app, `${SITE}/build/src/h.js`)) === false);
  expect(await exists(app, `${SITE}/build/src/h.js.map`)).toBe(false);
});
