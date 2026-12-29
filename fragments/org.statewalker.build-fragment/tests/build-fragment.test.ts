// The fragment builder on the test application (statewalker/statewalker-root#1102): the sources of
// org.statewalker.hello, as a project, built into the archive Node's tooling makes of the same
// folder; one half built again by an edit of its own files; a failed half keeping the last good
// archive, its error at its file and line; what the host does not share refused; none of the
// project's code run.

import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ArchiveManifest } from "@statewalker/core.sdk/archive";
import { hash16 } from "@statewalker/core.sdk/archive";
import { buildFragmentArchive } from "@statewalker/devkit.app.node";
import {
  Build,
  type BuildInfo,
  ListProblems,
  type ProjectProblem,
} from "@statewalker/fragment.build/api";
import { ListFiles, ReadFile } from "@statewalker/system.files/api";
import { afterAll, expect, test } from "vitest";
import { ID } from "../src/api.js";
import { start } from "./app.js";

const HELLO = join(import.meta.dirname, "..", "..", "org.statewalker.hello");
const PROJECT = "resource://w/hello";

/** The files of a fragment's folder that make it: its package.json and its sources. */
const sourcesOf = (folder: string) =>
  Object.fromEntries(
    [
      "package.json",
      ...(readdirSync(join(folder, "src"), { recursive: true }) as string[])
        .filter((f) => /\.\w+$/.test(f))
        .map((f) => `src/${f}`),
    ].map((f) => [f, readFileSync(join(folder, f), "utf8")]),
  );

async function project(files: Record<string, string>, config: object = {}) {
  const app = await start(["w"]);
  const write = (path: string, text: string) => app.write(app.alice, `${PROJECT}/${path}`, text);
  const read = async (path: string) =>
    (
      await app.ok<{ text: string }>(app.alice, ReadFile, {
        uri: `${PROJECT}/build/archive/${path}`,
      })
    ).text;
  await write(
    ".project/manifest.json",
    JSON.stringify({ name: "hello", builders: [{ id: ID, npm: false, ...config }] }),
  );
  for (const [path, text] of Object.entries(files)) await write(path, text);
  return {
    ...app,
    write,
    read,
    build: async () =>
      (await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: "hello" })).builds[0],
    problems: async () =>
      (await app.ok<{ problems: ProjectProblem[] }>(app.alice, ListProblems, { project: "hello" }))
        .problems,
    manifest: async () => JSON.parse(await read("fragment.json")) as ArchiveManifest,
    files: async () =>
      (
        await app.ok<{ entries: { name: string }[] }>(app.alice, ListFiles, {
          uri: `${PROJECT}/build/archive`,
        })
      ).entries
        .map((e) => e.name)
        .sort(),
  };
}

const out = mkdtempSync(join(tmpdir(), "hello-archive-"));
afterAll(() => rmSync(out, { recursive: true, force: true }));

test("hello's sources become the archive Node's tooling makes, but for the bundler's text", async () => {
  const app = await project(sourcesOf(HELLO));
  expect(await app.build()).toEqual(expect.objectContaining({ builder: ID, state: "ok" }));
  const ours = await app.manifest();
  const imports = Object.values(ours.halves).flatMap((h) => h.imports);
  const { manifest: theirs } = await buildFragmentArchive(HELLO, { shared: imports, out });
  // everything but the names their content gives the modules
  const shape = (m: ArchiveManifest) => ({
    ...m,
    halves: Object.fromEntries(
      Object.entries(m.halves).map(([name, { imports, optional }]) => [
        name,
        { imports, optional },
      ]),
    ),
  });
  expect(shape(ours)).toEqual(shape(theirs));
  // the folder holds the archive alone, each module named by its content
  expect(await app.files()).toEqual(
    ["fragment.json", ...Object.values(ours.halves).map((h) => h.file)].sort(),
  );
  for (const { file, hash } of Object.values(ours.halves))
    expect(await hash16(await app.read(file))).toBe(hash);
});

test("an edit builds its own half again; a failed one leaves the last good archive", async () => {
  const app = await project(sourcesOf(HELLO));
  await app.build();
  const first = await app.manifest();

  const server = sourcesOf(HELLO)["src/server.ts"] as string;
  await app.write("src/server.ts", `${server}\nexport const edited = true;\n`);
  await app.build();
  const second = await app.manifest();
  expect(second.halves.runtime).toEqual(first.halves.runtime);
  expect(second.halves.server?.hash).not.toBe(first.halves.server?.hash);
  // the module it replaced is gone
  expect(await app.files()).not.toContain(first.halves.server?.file);

  await app.write("src/server.ts", `${server}\nexport const edited = ;\n`);
  expect((await app.build())?.state).toBe("failed");
  expect(await app.manifest()).toEqual(second);
  expect(await app.files()).toContain(second.halves.server?.file);
  expect(await app.problems()).toEqual([
    expect.objectContaining({
      path: "src/server.ts",
      line: server.split("\n").length + 1,
      severity: "error",
    }),
  ]);

  await app.write("src/server.ts", server);
  expect((await app.build())?.state).toBe("ok");
  expect(await app.manifest()).toEqual(first);
  expect(await app.problems()).toEqual([]);
});

const SMALL = {
  "package.json": JSON.stringify({ name: "@example/small", version: "2.0.0" }),
  "src/api.ts": 'export const ID = "org.example.small";\n',
  "src/index.ts":
    'import { defineFragment } from "@statewalker/core.sdk";\nimport { ID as SMALL } from "./api.js";\nexport default defineFragment({ id: SMALL, client: { source: "../client/client.tsx" }, contributes: [] });\n',
  "client/client.tsx":
    'import { useState } from "react";\nexport const Small = () => <b>{useState(0)[0]}</b>;\n',
};

test("a client half is built for the page; an edit of it leaves the runtime half as it is", async () => {
  const app = await project(SMALL);
  await app.build();
  const first = await app.manifest();
  expect(first).toMatchObject({ id: "org.example.small", version: "2.0.0" });
  expect(first.halves.server).toBeUndefined();
  expect(first.halves.client?.imports).toEqual(["react", "react/jsx-runtime"]);
  await app.write("client/client.tsx", SMALL["client/client.tsx"].replace("<b>", "<b id='x'>"));
  await app.build();
  const second = await app.manifest();
  expect(second.halves.runtime).toEqual(first.halves.runtime);
  expect(second.halves.client?.hash).not.toBe(first.halves.client?.hash);
});

test("a server part in the definition itself is in the archive, as Node's tooling has it", async () => {
  const app = await project({
    ...SMALL,
    "src/index.ts": SMALL["src/index.ts"]
      .replace("{ defineFragment }", "{ defineFragment, defineServer }")
      .replace("contributes", "server: defineServer({ hi: () => 1 }), contributes"),
  });
  expect((await app.build())?.state).toBe("ok");
  const { halves } = await app.manifest();
  expect(halves.server).toEqual(halves.runtime);
});

test("a CommonJS library's require of a page's module is an import of it", async () => {
  const app = await project({
    ...SMALL,
    "client/lib.cjs":
      'var React = require("react");\nexports.name = React.default.name + React.useState();\n',
    "client/client.tsx": 'import { name } from "./lib.cjs";\nexport const Small = () => name;\n',
  });
  expect((await app.build())?.state).toBe("ok");
  const half = (await app.manifest()).halves.client;
  expect(half).toMatchObject({ imports: ["react"] });
  expect(half?.optional).toBeUndefined();
  // loaded with a page's React in the import's place
  const react = `data:text/javascript,${encodeURIComponent("export const useState = () => '!'; export default { name: 'react' };")}`;
  const code = (await app.read(half?.file ?? "")).replaceAll('"react"', JSON.stringify(react));
  const { Small } = await import(
    /* @vite-ignore */ `data:text/javascript,${encodeURIComponent(code)}`
  );
  expect(Small()).toBe("react!");
});

test("building runs none of the project's code; an id that is computed is a problem", async () => {
  const app = await project({
    ...SMALL,
    "src/index.ts": `globalThis.ran = true;\nthrow new Error("run");\n${SMALL["src/index.ts"]}`,
  });
  expect((await app.build())?.state).toBe("ok");
  expect((globalThis as { ran?: boolean }).ran).toBeUndefined();
  await app.write("src/api.ts", 'export const ID = ["org.example", "small"].join(".");\n');
  expect((await app.build())?.state).toBe("failed");
  expect((await app.problems())[0]).toMatchObject({
    path: "src/index.ts",
    message: expect.stringContaining("not a string"),
  });
});

test("a platform module the host does not share is a problem", async () => {
  const app = await project(SMALL, { shared: ["@statewalker/core.sdk/schema"] });
  expect((await app.build())?.state).toBe("failed");
  expect((await app.problems())[0]?.message).toContain('"@statewalker/core.sdk" is imported');
});

test("a project that is no fragment says what it lacks", async () => {
  const app = await project({ "readme.md": "# Notes\n" });
  expect((await app.build())?.state).toBe("failed");
  expect((await app.problems())[0]?.message).toContain("package.json");
});

test("a fragment of two small files builds: the README's example", async () => {
  const p = await project({
    "package.json": JSON.stringify({ name: "@example/ping", version: "1.0.0" }),
    "src/api.ts": `
import { declare } from "@statewalker/core.sdk/schema";
export const ID = "org.example.ping";
export const Ping = declare(ID).command("ping", { title: "Ping", access: "read", input: {} });
`,
    "src/index.ts": `
import { command, defineFragment } from "@statewalker/core.sdk";
import { ID, Ping } from "./api.js";
export default defineFragment({ id: ID, contributes: [command(Ping, async () => "pong")] });
`,
  });
  expect((await p.build())?.state).toBe("ok");
  expect(await p.manifest()).toMatchObject({ id: "org.example.ping", version: "1.0.0" });
  expect(await p.files()).toEqual(["fragment.json", expect.stringMatching(/^runtime\.\w+\.js$/)]);
});
