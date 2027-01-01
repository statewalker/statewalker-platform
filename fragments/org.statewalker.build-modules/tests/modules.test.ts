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

const SHEET = `@import "tailwindcss";
@import "./colors.css";
@theme inline { --color-brand: var(--brand); }
`;

test("a stylesheet that starts from Tailwind has the rules of the classes in use, and follows them", async () => {
  const app = await project();
  const write = (path: string, text: string) => app.write(app.alice, `${SITE}/${path}`, text);
  await write("src/styles.css", SHEET);
  await write("src/colors.css", ":root { --brand: teal }\n");
  await write(
    "src/main.tsx",
    'export const App = () => <b className={`flex \u0024{1 ? "hover:bg-brand/50" : "w-[37px]"}`} />;\n',
  );
  await write(
    "index.html",
    '<!doctype html><body class="min-h-dvh"><script type="module" src="./src/main.js"></script>\n',
  );
  const { builds } = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: "web" });
  expect(builds[0]?.state).toBe("ok");
  const css = () => text(app, `${SITE}/build/src/styles.css`);
  const first = await css();
  for (const rule of [".flex", ".hover\\:bg-brand\\/50", ".w-\\[37px\\]", ".min-h-dvh"])
    expect(first).toContain(rule);
  expect(first).toContain("--brand: teal");
  // its reset, and no class that nobody uses
  expect(first).toContain("box-sizing: border-box");
  expect(first).not.toContain(".grid {");

  // a class that holds signs of the language, or starts with a digit
  await write(
    "src/list.tsx",
    `export const List = () => <ul className="2xl:p-7 data-[state=open]:m-3 grid-cols-[1fr,2fr] [&>li]:p-5 has-[>svg]:p-6" />;\n`,
  );
  await until(async () => (await css()).includes("grid-template-columns"));
  for (const rule of ["xl\\:p-7", "\\[state\\=open\\]\\:m-3", "li\\]\\:p-5", "svg\\]\\:p-6"])
    expect(await css()).toContain(rule);

  await write("src/h.ts", 'export const h = "grid";\n');
  await until(async () => (await css()).includes(".grid {"));
  // an edit that brings no class leaves it as it is
  const at = await mtime(app, `${SITE}/build/src/styles.css`);
  await write("src/h.ts", 'export const h = "grid"; // same\n');
  await until(async () => (await text(app, `${SITE}/build/src/h.js`)).includes("same"));
  await until(async () => (await status(app))?.state === "ok");
  expect(await mtime(app, `${SITE}/build/src/styles.css`)).toBe(at);
  // and follows what it imports
  await write("src/colors.css", ":root { --brand: tomato }\n");
  await until(async () => (await css()).includes("--brand: tomato"));

  await write("src/styles.css", '@import "tailwindcss";\nb { @apply no-such-class; }\n');
  await until(async () => (await status(app))?.state === "failed");
  const { problems } = await app.ok<{ problems: ProjectProblem[] }>(app.alice, ListProblems, {});
  expect(problems).toEqual([
    expect.objectContaining({
      builder: ID,
      path: "src/styles.css",
      message: expect.stringContaining("no-such-class"),
    }),
  ]);
  // as it was, until it can be made again; a plain one is copied
  expect(await css()).toContain(".grid {");
  await write("src/styles.css", "b { color: red }\n");
  await until(async () => (await css()) === "b { color: red }\n");
});

test("packages come in the versions of package.json; only what the page is made of is built", async () => {
  const app = await project({
    name: "web",
    builders: [{ id: ID, include: ["index.html", "src/"] }],
  });
  const write = (path: string, text: string) => app.write(app.alice, `${SITE}/${path}`, text);
  await write("server/api.ts", 'export default () => "not for the page";\n');
  await write(
    "package.json",
    JSON.stringify({ dependencies: { react: "^19.0.0", "@a/b": "1.2.3", local: "workspace:*" } }),
  );
  await write(
    "src/main.tsx",
    'import "react/dom";\nimport "react-dom";\nimport "@a/b/c";\nimport "local";\nimport "npm:react@18";\nexport const a = <b />;\n',
  );
  await app.ok(app.alice, Build, { project: "web" });
  const main = () => text(app, `${SITE}/build/src/main.js`);
  const urls = [...(await main()).matchAll(/https:\/\/esm\.sh\/([^"]+)/g)].map((m) => m[1]);
  expect(urls.sort()).toEqual([
    "@a/b@1.2.3/c",
    "local",
    "react-dom",
    "react@18",
    "react@^19.0.0/dom",
    "react@^19.0.0/jsx-dev-runtime",
  ]);
  for (const path of ["server/api.js", "style.css", "package.json"])
    expect(await exists(app, `${SITE}/build/${path}`), path).toBe(false);
  await write("package.json", JSON.stringify({ dependencies: { react: "^20.0.0" } }));
  await until(async () => (await main()).includes("react@^20.0.0/dom"));
});
