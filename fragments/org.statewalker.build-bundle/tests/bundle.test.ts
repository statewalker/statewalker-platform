// The server bundle on the test application (statewalker/statewalker-root#859): a project's entry
// bundled with its imports (its own modules, a package of its node_modules) into the manifest's
// output folder; editing an imported file builds it again, editing another file does not; esbuild's
// errors are problems at their file and line, gone when fixed; a missing module that appears
// builds it again; a Worker project (wrangler.jsonc) has the nature.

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
import { esbuild } from "../src/esbuild.js";
import { RT, start, until } from "./app.js";

const SITE = "resource://w/api";

async function project(
  manifest: object = { name: "api", builders: [{ id: ID, entry: "src/worker.ts" }] },
) {
  const app = await start(["w"]);
  const { alice, write } = app;
  await write(alice, `${SITE}/.project/manifest.json`, JSON.stringify(manifest));
  await write(
    alice,
    `${SITE}/src/worker.ts`,
    'import { greet } from "./lib/greet.ts";\nimport { shout } from "hello";\nexport const answer = (who: string): string => shout(greet(who));\n',
  );
  await write(
    alice,
    `${SITE}/src/lib/greet.ts`,
    "export const greet = (who: string) => 'hello, ' + who;\n",
  );
  await write(
    alice,
    `${SITE}/node_modules/hello/package.json`,
    JSON.stringify({ name: "hello", version: "1.0.0", type: "module", exports: "./index.js" }),
  );
  await write(
    alice,
    `${SITE}/node_modules/hello/index.js`,
    "export const shout = (s) => s.toUpperCase() + '!';\n",
  );
  await write(alice, `${SITE}/notes.md`, "# notes\n");
  return app;
}

type App = Awaited<ReturnType<typeof project>>;

const text = async (app: App, uri: string) =>
  (await app.ok<{ text: string }>(app.alice, ReadFile, { uri })).text;
const mtime = async (app: App, uri: string) =>
  (await app.ok<{ mtime?: number }>(app.alice, StatFile, { uri })).mtime;
const status = async (app: App) =>
  (await app.ok<{ builds: BuildInfo[] }>(app.alice, BuildStatus, { project: "api" })).builds[0];
const problems = async (app: App) =>
  (await app.ok<{ problems: ProjectProblem[] }>(app.alice, ListProblems, { project: "api" }))
    .problems;

/** The bundle, run: its `answer`. */
async function answer(code: string, who: string): Promise<string> {
  const mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
  return mod.answer(who);
}

test("the entry is bundled with its imports into the output folder", async () => {
  const app = await project();
  const { builds } = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: "api" });
  expect(builds[0]).toEqual(
    expect.objectContaining({ builder: ID, state: "ok", problems: 0, title: "Server bundle" }),
  );
  const code = await text(app, `${SITE}/build/worker.js`);
  expect(await answer(code, "world")).toBe("HELLO, WORLD!");
  // with its source map, which names the project's files
  const map = JSON.parse(await text(app, `${SITE}/build/worker.js.map`));
  expect(map.sources).toEqual(expect.arrayContaining(["~/src/worker.ts", "~/src/lib/greet.ts"]));
});

test("an entry that imports hundreds of modules is bundled", async () => {
  const app = await project();
  const names = Array.from({ length: 300 }, (_, i) => `m${i}`);
  // (fifty at once: one after another they took most of the test's time)
  for (let from = 0; from < names.length; from += 50)
    await Promise.all(
      names
        .slice(from, from + 50)
        .map((n) => app.write(app.alice, `${SITE}/src/${n}.ts`, `export const ${n} = "${n}";\n`)),
    );
  await app.write(
    app.alice,
    `${SITE}/src/worker.ts`,
    names.map((n) => `export * from "./${n}.ts";\n`).join(""),
  );
  await app.ok(app.alice, Build, { project: "api" });
  expect(await problems(app)).toEqual([]);
  expect(await text(app, `${SITE}/build/worker.js`)).toContain("m299");
  // (a slow machine needs over 30 s: statewalker/statewalker-platform#804)
}, 90_000);

test("editing an imported file builds the bundle again; editing another file does not", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "api" });
  const at = await mtime(app, `${SITE}/build/worker.js`);
  await app.write(app.alice, `${SITE}/notes.md`, "# more notes\n");
  const before = (await status(app))?.at ?? 0;
  await until(async () => ((await status(app))?.at ?? 0) > before);
  expect(await mtime(app, `${SITE}/build/worker.js`)).toBe(at);

  await app.write(
    app.alice,
    `${SITE}/src/lib/greet.ts`,
    "export const greet = (who: string) => 'bonjour, ' + who;\n",
  );
  await until(async () => (await text(app, `${SITE}/build/worker.js`)).includes("bonjour"));
  expect(await answer(await text(app, `${SITE}/build/worker.js`), "monde")).toBe("BONJOUR, MONDE!");
});

test("esbuild's errors are problems at their file and line, gone when fixed", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "api" });
  const good = await text(app, `${SITE}/build/worker.js`);
  await app.write(
    app.alice,
    `${SITE}/src/lib/greet.ts`,
    "export const greet = (who: string) => {\n  return 'hi ' + who\n  oops oops;\n};\n",
  );
  await until(async () => (await status(app))?.state === "failed");
  const [p, ...rest] = await problems(app);
  expect(rest).toEqual([]);
  expect(p).toEqual(
    expect.objectContaining({
      project: SITE,
      builder: ID,
      path: "src/lib/greet.ts",
      line: 3,
      column: 8,
      severity: "error",
    }),
  );
  // the last good bundle stays
  expect(await text(app, `${SITE}/build/worker.js`)).toBe(good);
  await app.write(
    app.alice,
    `${SITE}/src/lib/greet.ts`,
    "export const greet = (who: string) => 'hi ' + who;\n",
  );
  await until(async () => (await status(app))?.state === "ok");
  expect(await problems(app)).toEqual([]);
});

test("a module the bundle misses: a problem until it appears, then it builds by itself", async () => {
  const app = await project();
  await app.write(
    app.alice,
    `${SITE}/src/worker.ts`,
    'import { more } from "./more.ts";\nexport const answer = (w: string) => more(w);\n',
  );
  await app.ok(app.alice, Build, { project: "api" });
  expect((await problems(app))[0]?.message).toMatch(/Could not resolve "\.\/more\.ts"/);
  await app.write(
    app.alice,
    `${SITE}/src/more.ts`,
    "export const more = (w: string) => 'more ' + w;\n",
  );
  await until(async () => (await status(app))?.state === "ok");
  expect(await answer(await text(app, `${SITE}/build/worker.js`), "x")).toBe("more x");
});

test("a Worker project has the nature: built with the defaults, no builder named", async () => {
  const app = await project({ name: "api" });
  await app.write(app.alice, `${SITE}/wrangler.jsonc`, "{}\n");
  const { builds } = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: "api" });
  expect(builds.map((b) => b.builder)).toEqual([ID]);
  expect(await answer(await text(app, `${SITE}/build/worker.js`), "w")).toBe("HELLO, W!");
  expect(RT).toBe("alice/bundle");
});

test("the module that wrangler.jsonc names as its Worker is the entry, also once it names another", async () => {
  const app = await project({ name: "api" });
  const settings = (main: string) =>
    app.write(app.alice, `${SITE}/wrangler.jsonc`, `{\n  // the Worker\n  "main": "${main}", }\n`);
  await settings("./src/lib/greet.ts");
  await app.ok(app.alice, Build, { project: "api" });
  expect(await text(app, `${SITE}/build/greet.js`)).toContain("hello, ");
  await settings("src/worker.ts");
  await app.ok(app.alice, Build, { project: "api" });
  expect(await answer(await text(app, `${SITE}/build/worker.js`), "you")).toBe("HELLO, YOU!");
});

test("an entry or a bundle path outside the project is refused: nothing read, nothing written", async () => {
  const app = await project();
  await app.write(app.alice, "resource://w/secret.ts", "export const answer = () => 'leaked';\n");
  const cases: [object, RegExp][] = [
    [{ entry: "../secret.ts" }, /bundle entry/],
    [{ entry: "/etc/passwd" }, /bundle entry/],
    [{ entry: "resource://w/secret.ts" }, /bundle entry/],
    [{ entry: ".project/manifest.json" }, /bundle entry/],
    [{ entry: "src/worker.ts", out: "../escaped.js" }, /bundle output/],
    [{ entry: "src/worker.ts", out: ".git/hooks/x.js" }, /bundle output/],
  ];
  for (const [config, why] of cases) {
    await app.write(
      app.alice,
      `${SITE}/.project/manifest.json`,
      JSON.stringify({ name: "api", builders: [{ id: ID, ...config }] }),
    );
    const { builds } = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: "api" });
    expect(builds[0]?.state, JSON.stringify(config)).toBe("failed");
    expect(builds[0]?.error, JSON.stringify(config)).toMatch(why);
    expect((await problems(app))[0]?.path).toBe(".project/manifest.json");
  }
  for (const uri of [`${SITE}/build`, "resource://w/escaped.js", `${SITE}/.git`]) {
    const { exists } = await app.ok<{ exists: boolean }>(app.alice, StatFile, { uri });
    expect(exists, uri).toBe(false);
  }
});

test("a source made narrower than the output folder takes every output away: no stale bundle keeps it", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "api" });
  expect(await text(app, `${SITE}/build/worker.js`)).toContain("hello, ");
  // greet.ts is hidden from bob from now on: the bundle (and its map, which quotes it) must go
  await app.h.api("runtime", RT, "setRules", [
    { path: `${SITE}/src/lib/greet.ts`, mode: "hidden", user: "bob" },
  ]);
  const { builds } = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: "api" });
  expect(builds[0]?.state).toBe("failed"); // its import is missing now
  for (const uri of [`${SITE}/build/worker.js`, `${SITE}/build/worker.js.map`]) {
    const { exists } = await app.ok<{ exists: boolean }>(app.alice, StatFile, { uri });
    expect(exists, uri).toBe(false);
  }
});

test("esbuild on Node says its version: the Astro builder fetches the WASM of the same", async () => {
  expect((await esbuild()).version).toMatch(/^\d+\.\d+\.\d+$/);
});
