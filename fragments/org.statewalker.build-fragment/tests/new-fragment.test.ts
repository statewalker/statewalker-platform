// A new fragment's project (statewalker/statewalker-root#1178, #1179): it builds as it is written, and the
// TypeScript editor knows the platform's packages, which no registry has.

import { withServer } from "@statewalker/core.sdk";
import { Build, type BuildInfo, ListProblems } from "@statewalker/fragment.build/api";
import typescript from "@statewalker/fragment.typescript";
import { Completions, Diagnostics } from "@statewalker/fragment.typescript/api";
import { useTypeScriptLibs } from "@statewalker/fragment.typescript/libs";
import { nodeLibs } from "@statewalker/fragment.typescript/node";
import { server as typescriptServer } from "@statewalker/fragment.typescript/server";
import { expect, test } from "vitest";
import { newFragment } from "../src/new-fragment.js";
import { start } from "./app.js";
import { threads } from "./loader.js";

const AT = "resource://w/list";
const files = newFragment("Shopping list");
useTypeScriptLibs(nodeLibs);

async function project() {
  const app = await start(["w"], [withServer(typescript, typescriptServer)], threads().loader);
  for (const [path, text] of Object.entries(files))
    await app.write(app.alice, `${AT}/${path}`, text);
  const ask = <T>(command: { id: string }, args: object) => app.ok<T>(app.alice, command, args);
  const said = async (path: string) =>
    (
      await ask<{ diagnostics: { line: number; message: string }[] }>(Diagnostics, {
        uri: `${AT}/${path}`,
      })
    ).diagnostics.map(({ line, message }) => `${path}:${line} ${message}`);
  return { ...app, ask, said };
}

test("it builds as it is", async () => {
  const { ask } = await project();
  const { builds } = await ask<{ builds: BuildInfo[] }>(Build, { project: "Shopping list" });
  expect(await ask(ListProblems, { project: "Shopping list" })).toEqual({ problems: [] });
  expect(builds.map((b) => b.state)).toEqual(["ok"]);
});

test("its editor has the platform's types, and says a wrong use at its line", async () => {
  const { ask, said, write, alice } = await project();
  for (const path of [
    "src/api.ts",
    "src/server.ts",
    "src/index.ts",
    "src/items.ts",
    "tests/app.test.ts",
  ])
    expect(await said(path)).toEqual([]);

  // a handler's input is of the command's schema
  const index = files["src/index.ts"] ?? "";
  const wrong = index.replace("add(text.trim())", "add(text.trimm())");
  await write(alice, `${AT}/src/index.ts`, wrong);
  const line = wrong.slice(0, wrong.indexOf("trimm")).split("\n").length;
  expect(await said("src/index.ts")).toEqual([
    expect.stringMatching(`^src/index.ts:${line} Property 'trimm' does not exist on type 'string'`),
  ]);
  const { entries } = await ask<{ entries: { name: string }[] }>(Completions, {
    uri: `${AT}/src/index.ts`,
    offset: wrong.indexOf("ctx.get(Items).all") + 4,
  });
  expect(entries.map((c) => c.name)).toEqual(expect.arrayContaining(["command", "get", "setting"]));
});

test("a package of the project's own goes before the platform's", async () => {
  const { said, write, alice } = await project();
  const own = `${AT}/node_modules/@statewalker/core.sdk`;
  await write(alice, `${own}/package.json`, `{ "version": "9.0.0", "types": "own.d.ts" }`);
  await write(alice, `${own}/own.d.ts`, "export declare const mine: number;\n");
  await write(
    alice,
    `${AT}/src/own.ts`,
    `import { mine } from "@statewalker/core.sdk";\nexport const text: string = mine;\n`,
  );
  expect(await said("src/own.ts")).toEqual([
    "src/own.ts:2 Type 'number' is not assignable to type 'string'.",
  ]);
});
