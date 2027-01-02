// Types of npm packages (statewalker/statewalker-platform#394), through the fragment's commands: an
// import of a package is answered with its declarations, from the project's node_modules, else from
// the npm registry (here one on the loopback, tests/registry.ts) unless the setting says no.

import { gzipSync } from "node:zlib";
import { WriteFile } from "@statewalker/system.files/api";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import {
  Completions,
  DefinitionAt,
  Diagnostics,
  QuickInfoAt,
  ReferencesAt,
  RenameSymbol,
} from "../src/api.js";
import { typesRegistry, useTypesRegistry } from "../src/libs.js";
import { waiting } from "../src/projects.js";
import { type Json, RT, start } from "./app.js";
import { tar, testRegistry } from "./registry.js";

// a question waits for the types of its packages, however busy the machine is
waiting.ms = 50_000;

const DECLARED = (type: string) => `/** The client. */
export declare class Client {
  /** Sends it. */
  send(text: string): ${type};
}
`;
/** Types that fit the limit of a program once or twice, not three times. */
const BIG = `export declare const big: 1;/*${"x".repeat(5_800_000)}*/`;
let registry: Awaited<ReturnType<typeof testRegistry>>;
const before = typesRegistry();

beforeAll(async () => {
  registry = await testRegistry({
    // two versions, its types in `exports`, another package's type in its own
    "@acme/sdk": {
      "1.0.0": { manifest: { types: "index.d.ts" }, files: { "index.d.ts": DECLARED("number") } },
      "2.1.0": {
        manifest: {
          exports: {
            ".": { types: "./dist/main.d.ts" },
            "./extra": { types: "./dist/extra.d.ts" },
          },
          dependencies: { replies: "^1.0.0" },
        },
        files: {
          "dist/main.d.ts": `import type { Reply } from "replies";\n${DECLARED("Reply")}`,
          "dist/extra.d.ts": "export declare const extra: boolean;\n",
          "dist/main.js": "export class Client {}\n",
        },
      },
    },
    replies: {
      "1.4.0": { files: { "index.d.ts": "export interface Reply { id: number }\n" } },
      "2.0.0": { files: { "index.d.ts": "export interface Reply { id: string }\n" } },
    },
    // JavaScript alone, its types apart
    plain: { "3.2.0": { files: { "index.js": "exports.one = 1;\n" } } },
    "@types/plain": {
      "3.0.5": { files: { "index.d.ts": "export const one: number;\n" } },
      "4.0.0": { files: { "index.d.ts": "export const one: string;\n" } },
    },
    untyped: { "1.0.0": { files: { "index.js": "" } } },
    "@types/node": {
      "26.0.0": {
        files: {
          "index.d.ts":
            'declare module "node:fs" { export function readFileSync(p: string): string }\n',
        },
      },
    },
    // files that declare nothing, beside its types
    mixed: {
      "1.0.0": {
        files: {
          "index.d.ts": "export declare const m: 1;\n",
          "style.css": "a {}",
          "data.json": "{}",
          "sub.js": "exports.a = 1;",
        },
      },
    },
    big: { "1.0.0": { files: { "index.d.ts": BIG } } },
    bigger: { "1.0.0": { files: { "index.d.ts": BIG } } },
    // an archive that says a file of it goes back
    broken: {
      "1.0.0": {
        files: {},
        archive: gzipSync(tar({ "index.d.ts": "" }, "package", "-0000001000\0")),
      },
    },
    // 160 MB of nothing, in a small archive
    bomb: { "1.0.0": { files: {}, archive: gzipSync(tar({ "a.bin": "\0".repeat(160_000_000) })) } },
    huge: { "1.0.0": { files: { "index.d.ts": `/*${"x".repeat(6_100_000)}*/` } } },
  });
});
beforeEach(() => {
  useTypesRegistry(registry.url);
  registry.asked();
});
afterAll(async () => {
  useTypesRegistry(before);
  await registry.close();
});

const MAIN = "resource://notes/web/main.ts";

async function project(files: Record<string, string>, main: string) {
  const s = await start();
  const write = (path: string, text: string) =>
    s.ok(s.alice, WriteFile, { uri: `resource://notes/web/${path}`, text });
  await write(".project/manifest.json", '{ "name": "web" }');
  for (const [path, text] of Object.entries(files)) await write(path, text);
  await write("main.ts", main);
  const problems = async (text?: string) =>
    (await s.ok(s.alice, Diagnostics, { uri: MAIN, ...(text ? { text } : {}) })).diagnostics.map(
      (d: Json) => [d.code, d.line, d.severity],
    );
  return { ...s, write, problems };
}

const USE = `import { Client } from "@acme/sdk";
const reply = new Client().send("hello");
export const wrong: string = reply.id;
`;

test("a package's types come from the registry, with those it imports itself", async () => {
  const { ok, alice, problems } = await project({}, USE);
  expect(await problems()).toEqual([[2322, 3, "error"]]);
  // the archives alone, once each; the version its own package.json asks for
  expect(registry.asked()).toEqual(["@acme/sdk@2.1.0", "replies@1.4.0"]);

  const { info } = await ok(alice, QuickInfoAt, { uri: MAIN, line: 2, column: 29 });
  expect(info).toMatchObject({ documentation: "Sends it." });
  expect(info.text).toMatch(/send\(text: string\): Reply/);
  const text = `${USE}reply.`;
  const { entries } = await ok(alice, Completions, { uri: MAIN, text, offset: text.length });
  expect(entries.map((e: Json) => e.name)).toEqual(["id"]);
  expect(registry.asked()).toEqual([]);
}, 60_000);

test("what a package declares is no file of the project: named, never renamed", async () => {
  const { ok, run, alice, problems } = await project({}, USE);
  await problems();
  const at = { uri: MAIN, line: 2, column: 29 };
  const { definitions } = await ok(alice, DefinitionAt, at);
  expect(definitions).toEqual([expect.objectContaining({ lib: "@acme/sdk/dist/main.d.ts" })]);
  expect(definitions[0].uri).toBeUndefined();
  const { references } = await ok(alice, ReferencesAt, at);
  expect(references.map((r: Json) => r.uri)).toEqual([MAIN]);
  expect((await run(alice, RenameSymbol, { ...at, name: "post" })).code).toMatch(/no-rename/);
}, 60_000);

test("the project's package.json says the version, and is followed", async () => {
  const listed = (range: string) => JSON.stringify({ dependencies: { "@acme/sdk": range } });
  const { write, problems } = await project({ "package.json": listed("^1.0.0") }, USE);
  // `send` gives a number there
  expect(await problems()).toEqual([[2339, 3, "error"]]);
  expect(registry.asked()).toEqual(["@acme/sdk@1.0.0"]);
  await write("package.json", listed("^2.0.0"));
  expect(await problems()).toEqual([[2322, 3, "error"]]);
}, 60_000);

test("npm: and esm.sh imports name a package and its version", async () => {
  const { problems } = await project(
    {},
    `import { Client } from "npm:@acme/sdk@1";
import { extra } from "https://esm.sh/@acme/sdk@1/extra";
export const wrong: string = new Client().send("a");
export { extra };
`,
  );
  // version 1 has no `extra`
  expect(await problems()).toEqual([
    [2307, 2, "error"],
    [2322, 3, "error"],
  ]);
  expect(registry.asked()).toEqual(["@acme/sdk@1.0.0"]);
}, 60_000);

test("a package without types has those of @types, at its version; Node's modules have theirs", async () => {
  const { problems } = await project(
    {},
    `import { one } from "plain";
import { readFileSync } from "node:fs";
export const a: string = one;
export const b: number = readFileSync("x");
`,
  );
  expect(await problems()).toEqual([
    [2322, 3, "error"],
    [2322, 4, "error"],
  ]);
  expect(registry.asked()).toEqual(["@types/node@26.0.0", "@types/plain@3.0.5", "plain@3.2.0"]);
}, 60_000);

test("a package there is none of is an error, unless the project lists it; one without types is not", async () => {
  const main = `import "nothing-here";
import { a } from "untyped";
import { b } from "@acme/private";
import { c } from "@acme/near";
export { a, b, c };
`;
  const { problems } = await project(
    {
      "package.json": JSON.stringify({
        dependencies: { "@acme/private": "^1.0.0", "@acme/near": "workspace:*" },
      }),
    },
    main
      .replace('import "nothing-here"', 'import { n } from "nothing-here"')
      .replace("{ a,", "{ n, a,"),
  );
  expect(await problems()).toEqual([[2307, 1, "error"]]);
  // a package of the workspace is not the registry's to know
  expect(registry.asked()).toEqual([
    "@acme/private: none",
    "@types/untyped: none",
    "nothing-here: none",
    "untyped@1.0.0",
  ]);
}, 60_000);

test("a file with JSX has its runtime's types; one without asks for none", async () => {
  const { ok, alice, write } = await project({}, "export {};\n");
  const uri = "resource://notes/web/view.tsx";
  await write("view.tsx", "export const view = <p>1</p>;\n");
  await ok(alice, Diagnostics, { uri });
  expect(registry.asked()).toEqual(["react: none"]);
}, 60_000);

test("types over the limit are left out, and said to be", async () => {
  const { problems } = await project({}, 'import { x } from "huge";\nexport { x };\n');
  expect(await problems()).toEqual([[2307, 1, "info"]]);
}, 60_000);

test("the project's own node_modules go first, as the caller sees them", async () => {
  const own = "node_modules/@acme/sdk";
  const { ok, bob, problems, rules } = await project(
    {
      [`${own}/package.json`]: '{ "name": "@acme/sdk", "version": "9.0.0", "types": "own.d.ts" }',
      [`${own}/own.d.ts`]: DECLARED('"k-42"'),
    },
    'import { Client } from "@acme/sdk";\nexport const n: number = new Client().send("a");\n',
  );
  expect(await problems()).toEqual([[2322, 2, "error"]]);
  expect(registry.asked()).toEqual([]);
  // hidden from bob: he has the registry's, and nothing of the project's
  await rules([{ path: `resource://notes/web/${own}`, mode: "hidden", user: "bob" }]);
  const his = await ok(bob, Diagnostics, { uri: MAIN });
  expect(JSON.stringify(his)).not.toMatch(/k-42/);
  expect(JSON.stringify(his)).toMatch(/Reply/);
}, 60_000);

test("with the setting off, no name leaves; and an import is no error", async () => {
  const { h, problems } = await project({}, USE);
  await h.api(
    "runtime",
    RT,
    "setSetting",
    `workspace://${RT}`,
    "org.statewalker.typescript/package-types",
    false,
  );
  expect(await problems()).toEqual([]);
  expect(registry.asked()).toEqual([]);
}, 60_000);

test("a module of the platform has the types its fragment tells, asked of no registry", async () => {
  const code = `import type { Given } from "@acme/given/api";
export const wrong = (given: Given): string => given.answer;
`;
  const { problems } = await project({}, code);
  expect(await problems()).toEqual([[2322, 2, "error"]]);
  expect(registry.asked()).toEqual([]);
}, 60_000);

test("completions never wait for the registry, and have the types once they are here", async () => {
  const { ok, alice, problems } = await project({}, USE);
  const text = `${USE}reply.`;
  const complete = async () =>
    (await ok(alice, Completions, { uri: MAIN, text, offset: text.length })).entries.length;
  const go = registry.hold();
  expect(await complete()).toBe(0);
  go();
  await problems();
  expect(await complete()).toBe(1);
}, 60_000);

test("a registry that is not reached is no error of the code", async () => {
  useTypesRegistry("http://127.0.0.1:9/");
  const { problems } = await project({}, `import { readFile } from "node:fs/promises";\n${USE}`);
  expect(await problems()).toEqual([]);
}, 60_000);

test("another version in an import, or in the package.json while one comes, is followed", async () => {
  const at = (range: string) => `import { Client } from "npm:@acme/sdk@${range}";
export const n: null = new Client().send("a");
export const s: number = new Client().send("a");
`;
  const { write, problems } = await project({}, at("1"));
  expect(await problems()).toEqual([[2322, 2, "error"]]);
  await write("main.ts", at("9"));
  // no such version: nothing is known of it
  expect(await problems()).toEqual([]);
  await write("main.ts", at("2"));
  expect(await problems()).toEqual([
    [2322, 2, "error"],
    [2322, 3, "error"],
  ]);

  const listed = (range: string) => JSON.stringify({ dependencies: { "@acme/sdk": range } });
  await write("main.ts", USE);
  await write("package.json", listed("^1.0.0"));
  registry.asked();
  const fresh = await project({ "package.json": listed("^1.0.0") }, USE);
  const go = registry.hold();
  const early = fresh.problems();
  await fresh.write("package.json", listed("^2.0.0"));
  const later = fresh.problems();
  go();
  await Promise.all([early, later]);
  expect(await fresh.problems()).toEqual([[2322, 3, "error"]]);
}, 60_000);

test("a package installed after the registry's was read goes first", async () => {
  const { write, problems } = await project({}, USE);
  expect(await problems()).toEqual([[2322, 3, "error"]]);
  await write("node_modules/@acme/sdk/own.d.ts", DECLARED("{ id: string }"));
  await write(
    "node_modules/@acme/sdk/package.json",
    '{ "name": "@acme/sdk", "version": "9.0.0", "types": "own.d.ts" }',
  );
  expect(await problems()).toEqual([]);
}, 60_000);

test("a package's files without types are no errors, a side effect's import neither", async () => {
  const main = `import "mixed";
import "mixed/style.css";
import css from "mixed/style.css";
import data from "mixed/data.json";
import { a } from "mixed/sub";
import "node:fs";
import "nothing-here";
import { b } from "mixed/nothing";
export { css, data, a, b };
`;
  const { problems } = await project({}, main);
  expect(await problems()).toEqual([
    [2882, 7, "error"],
    [2307, 8, "error"],
  ]);
}, 60_000);

test("questions at once count a package's types once", async () => {
  const { problems } = await project(
    {},
    'import { big } from "big";\nimport { big as b } from "bigger";\nexport const x: 2 = big, y: 2 = b;\n',
  );
  const all = await Promise.all([problems(), problems(), problems(), problems()]);
  const both = [
    [2322, 3, "error"],
    [2322, 3, "error"],
  ];
  expect(all).toEqual(all.map(() => both));
}, 60_000);

test("an archive that unpacks to too much, or lies about its files, is left at that", async () => {
  const { problems } = await project(
    {},
    'import { x } from "bomb";\nimport { y } from "broken";\nexport { x, y };\n',
  );
  expect(await problems()).toEqual([[2307, 1, "info"]]);
}, 60_000);
