// The fragment builder on the test application (statewalker/statewalker-root#1102): the sources of
// org.statewalker.hello, as a project, built into the archive Node's tooling makes of the same
// folder; one half built again by an edit of its own files; a failed half keeping the last good
// archive, its error at its file and line; what the host does not share refused; none of the
// project's code run but its definition, apart (statewalker/statewalker-root#1138).

import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type FileRole, type FragmentManifest, sha256 } from "@statewalker/core.sdk/archive";
import { buildFragmentArchive } from "@statewalker/devkit.app.node";
import {
  Build,
  type BuildInfo,
  ListProblems,
  type ProjectProblem,
} from "@statewalker/fragment.build/api";
import { Commit, Init } from "@statewalker/fragment.git/api";
import { ListFiles } from "@statewalker/system.files/api";
import { BUILDS_FOLDER, ListProposals } from "@statewalker/system.fragments/api";
import { afterAll, expect, test } from "vitest";
import { ID, Release, RunHere } from "../src/api.js";
import { FEATURE } from "../src/templates.js";
import { start } from "./app.js";
import { threads } from "./loader.js";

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

/** `loader`: the host's Worker Loader, `null` for a host with none. */
async function project(
  files: Record<string, string>,
  config: object = {},
  loader: ReturnType<typeof threads>["loader"] | null = threads().loader,
) {
  // on this machine's disk, where git's own command line reads what is built
  const root = mkdtempSync(join(tmpdir(), "fragment-project-"));
  roots.push(root);
  const app = await start(
    [{ name: "w", files: { backend: "node", root } }],
    [],
    loader ?? undefined,
  );
  const builds = join(root, "hello", BUILDS_FOLDER);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: builds, encoding: "utf8" });
  const write = (path: string, text: string) => app.write(app.alice, `${PROJECT}/${path}`, text);
  const read = async (path: string) => git("show", `HEAD:${path}`);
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
    manifest: async () => JSON.parse(await read("fragment.json")) as FragmentManifest,
    files: async () => git("ls-tree", "--name-only", "HEAD").trim().split("\n"),
    git,
    builds,
  };
}

const roots: string[] = [];
const out = mkdtempSync(join(tmpdir(), "hello-archive-"));
afterAll(() => {
  for (const dir of [out, ...roots]) rmSync(dir, { recursive: true, force: true });
});

const fileOf = ({ files }: FragmentManifest, role: FileRole) => files.find((f) => f.role === role);

test("hello's sources become the archive Node's tooling makes, but for the bundler's text", async () => {
  const app = await project(sourcesOf(HELLO));
  expect(await app.build()).toEqual(expect.objectContaining({ builder: ID, state: "ok" }));
  expect(await app.problems()).toEqual([]);
  const ours = await app.manifest();
  const imports = ours.files.flatMap((f) => f.imports);
  const { manifest: theirs } = await buildFragmentArchive(HELLO, { shared: imports, out });
  // everything but the commit, which a project has none of, and what each bundler wrote
  const shape = ({ source, files, ...m }: FragmentManifest) => ({
    ...m,
    files: files.map(({ sha256, size, ...f }) => f),
  });
  expect(shape(ours)).toEqual(shape(theirs));
  expect(ours.commands).toContainEqual(
    expect.objectContaining({ id: "org.statewalker.hello/greet", access: "write", agents: true }),
  );
  expect(await app.files()).toEqual(["fragment.json", ...ours.files.map((f) => f.file)].sort());
  for (const { file, sha256: hash } of ours.files)
    expect(await sha256(await app.read(file))).toBe(hash);
});

test("an edit builds its own half again; a failed one leaves the last good archive", async () => {
  const app = await project(sourcesOf(HELLO));
  await app.build();
  const first = await app.manifest();

  const server = sourcesOf(HELLO)["src/server.ts"] as string;
  await app.write("src/server.ts", `${server}\nexport const edited = true;\n`);
  await app.build();
  const second = await app.manifest();
  expect(fileOf(second, "runtime")).toEqual(fileOf(first, "runtime"));
  expect(fileOf(second, "server")?.sha256).not.toBe(fileOf(first, "server")?.sha256);
  const code = await app.read("server.js");

  await app.write("src/server.ts", `${server}\nexport const edited = ;\n`);
  expect((await app.build())?.state).toBe("failed");
  expect(await app.manifest()).toEqual(second);
  expect(await app.read("server.js")).toBe(code);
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

test("a client half is built for the page, with its styles; an edit of it leaves the runtime half as it is", async () => {
  const { loader, loaded } = threads();
  const app = await project(SMALL, {}, loader);
  await app.build();
  const first = await app.manifest();
  expect(first).toMatchObject({ id: "org.example.small", version: "2.0.0" });
  expect(first.files.map((f) => f.role)).toEqual(["runtime", "client", "styles"]);
  expect(fileOf(first, "client")?.imports).toEqual(["react", "react/jsx-runtime"]);
  expect(await app.read("client.css")).not.toContain(".pt-7");
  await app.write(
    "client/client.tsx",
    SMALL["client/client.tsx"].replace("<b>", "<b className='pt-7'>"),
  );
  await app.build();
  const second = await app.manifest();
  expect(fileOf(second, "runtime")).toEqual(fileOf(first, "runtime"));
  expect(fileOf(second, "client")?.sha256).not.toBe(fileOf(first, "client")?.sha256);
  expect(await app.read("client.css")).toContain(".pt-7");
  // its definition did not change, and ran once
  expect(loaded).toHaveLength(1);
});

test("the package's own stylesheet, and what it imports, are among the styles; one missing is a problem", async () => {
  const app = await project({
    ...SMALL,
    "package.json": JSON.stringify({
      name: "@example/small",
      version: "2.0.0",
      exports: { "./styles.css": "./src/styles.css" },
    }),
    "src/styles.css": '@import "./more.css";\n.small { color: red }\n',
    "src/more.css": ".more { color: blue }\n",
  });
  expect((await app.build())?.state).toBe("ok");
  const css = await app.read("client.css");
  expect(css).toContain(".small");
  expect(css).toContain(".more");
  // and an edit of the imported one builds them again
  await app.write("src/more.css", ".other { color: blue }\n");
  await app.build();
  expect(await app.read("client.css")).toContain(".other");
  await app.write("src/styles.css", '@import "./none.css";\n');
  expect((await app.build())?.state).toBe("failed");
  expect((await app.problems())[0]).toMatchObject({
    path: "src/styles.css",
    message: expect.stringContaining("none.css"),
  });
  expect(await app.read("client.css")).toContain(".other");
});

test("a server part in the definition itself is in the archive, as Node's tooling has it", async () => {
  const app = await project({
    ...SMALL,
    "src/index.ts": SMALL["src/index.ts"]
      .replace("{ defineFragment }", "{ defineFragment, defineServer }")
      .replace("contributes", "server: defineServer({ hi: () => 1 }), contributes"),
  });
  expect((await app.build())?.state).toBe("ok");
  const manifest = await app.manifest();
  const { role: _, ...runtime } = fileOf(manifest, "runtime") as FragmentManifest["files"][number];
  expect(fileOf(manifest, "server")).toEqual({ role: "server", ...runtime });
});

test("a CommonJS library's require of a page's module is an import of it", async () => {
  const app = await project({
    ...SMALL,
    "client/lib.cjs":
      'var React = require("react");\nexports.name = React.default.name + React.useState();\n',
    "client/client.tsx": 'import { name } from "./lib.cjs";\nexport const Small = () => name;\n',
  });
  expect((await app.build())?.state).toBe("ok");
  const half = fileOf(await app.manifest(), "client");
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

test("none of the project's code runs in the host; an id that is computed is a problem", async () => {
  const app = await project({
    ...SMALL,
    "src/index.ts": `globalThis.ran = true;\n${SMALL["src/index.ts"]}`,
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

test("a definition that fails when it runs is a problem; the last good archive stays", async () => {
  const app = await project(SMALL);
  await app.build();
  const good = await app.manifest();
  await app.write("src/index.ts", `throw new Error("no luck");\n${SMALL["src/index.ts"]}`);
  expect((await app.build())?.state).toBe("failed");
  expect((await app.problems())[0]).toMatchObject({
    path: "src/index.ts",
    severity: "error",
    message: expect.stringContaining("no luck"),
  });
  expect(await app.manifest()).toEqual(good);
});

test("a host that can't run a definition leaves out what only that says, and warns", async () => {
  const app = await project(sourcesOf(HELLO), {}, null);
  expect((await app.build())?.state).toBe("ok");
  const manifest = await app.manifest();
  expect(manifest).toMatchObject({ id: "org.statewalker.hello", manifestVersion: 1 });
  expect(manifest.commands).toBeUndefined();
  expect(manifest.requires).toBeUndefined();
  expect(manifest.permissions.declared).toBeUndefined();
  expect(await app.problems()).toEqual([
    expect.objectContaining({
      severity: "warning",
      message: expect.stringContaining("Worker Loader"),
    }),
  ]);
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
  expect(await p.files()).toEqual(["fragment.json", "runtime.js"]);
});

test("each build is a commit in a repository of its own, and only the newest stays", async () => {
  const p = await project(SMALL);
  await p.build();
  const first = p.git("rev-parse", "HEAD").trim();
  expect(p.git("log", "--format=%s", "--all").trim()).toBe(
    "org.example.small 2.0.0, a development build",
  );
  // the same again is no new build
  await p.ok(p.alice, Build, { project: "hello", full: true });
  expect(p.git("rev-parse", "HEAD").trim()).toBe(first);

  await p.write("client/client.tsx", "export const Small = () => <i>two</i>;\n");
  await p.build();
  expect(p.git("branch", "--format=%(refname:short)").trim()).toBe("builds/2");
  expect(() => p.git("cat-file", "-e", first)).toThrow();
  p.git("fsck", "--strict");
  // no folder holds what is built, and an agent does not see the repository
  const names = async (token: string) =>
    (await p.ok<{ entries: { name: string }[] }>(token, ListFiles, { uri: PROJECT })).entries.map(
      (e) => e.name,
    );
  expect(await names(p.alice)).not.toContain("build");
  expect(await names(p.alice)).toContain(BUILDS_FOLDER);
  expect(await names(p.agent)).not.toContain(BUILDS_FOLDER);
});

test("a stable version is made of committed sources, is tagged and names their commit", async () => {
  const p = await project({
    ...SMALL,
    "package.json": JSON.stringify({
      name: "@example/small",
      version: "2.0.0",
      dependencies: { "@statewalker/core.sdk": "^0.1.0" },
    }),
  });
  const release = (token = p.alice) =>
    p.run<{ source: string }>(token, Release, { project: "hello" });
  expect((await release()).error).toMatch(/hello is no git repository.*only development builds/);
  await p.ok(p.alice, Init, { project: PROJECT });
  expect((await release()).error).toMatch(/^Commit the sources first: /);
  const { id } = await p.ok<{ id: string }>(p.alice, Commit, { project: PROJECT, message: "One" });

  const made = await release();
  expect(made).toMatchObject({ value: { id: "org.example.small", version: "2.0.0", source: id } });
  const tag = "org.example.small@2.0.0";
  const stable = JSON.parse(p.git("show", `${tag}:fragment.json`)) as FragmentManifest;
  expect(stable.source).toEqual({ repository: PROJECT, commit: id });
  expect(p.git("show", `${tag}:runtime.js`)).toBe(await p.read("runtime.js"));
  expect((await release()).error).toMatch(/there already/);
  expect((await release(p.carol)).status).toBe(403);

  // it stays, whatever is built after it
  await p.write("client/client.tsx", "export const Small = () => <i>two</i>;\n");
  await p.build();
  expect((await release()).error).toMatch(/^Commit the sources first: client\/client.tsx/);
  expect(JSON.parse(p.git("show", `${tag}:fragment.json`))).toEqual(stable);
  p.git("fsck", "--strict");
});

test("a host that loads no code says so when a build is to run there", async () => {
  const p = await project(SMALL);
  expect((await p.run(p.bob, RunHere, { project: "hello" })).error).toMatch(/built with/);
  expect(await p.ok(p.alice, ListProposals, {})).toEqual({ proposals: [] });
});

test("the start of a new feature builds as it is, and gives a command in the View menu", async () => {
  const files = FEATURE.files('Été 2027 – "Zoé"');
  expect(JSON.parse(files[".project/manifest.json"] ?? "")).toMatchObject({ builders: [ID] });
  const { ".project/manifest.json": _, ...sources } = files;
  const p = await project(sources);
  const build = await p.build();
  expect(await p.problems()).toEqual([]);
  expect(build?.state).toBe("ok");
  const manifest = await p.manifest();
  expect(manifest).toMatchObject({ id: "local.ete-2027-zoe", version: "0.1.0" });
  expect(manifest.commands).toEqual([
    expect.objectContaining({ id: "local.ete-2027-zoe/say-hello" }),
  ]);
});

test("a project that is no fragment is told where its manifest is and what it lacks", async () => {
  const p = await project({ "a.txt": "a" });
  await p.write(".project/manifest.json", JSON.stringify({ name: "hello" }));
  const r = await p.run(p.alice, Release, { project: "hello" });
  expect(r.error).toMatch(
    /^The project hello is no fragment.*\.project\/manifest\.json has to say "builders"/,
  );
});
