// The notebooks builder on workerd (statewalker/statewalker-root#859, statewalker-platform#344's
// host tests): its test application as a Worker (`tests/hosts/entry-workerd.ts`) under `workerd
// serve`, Durable Objects on disk, driven over HTTP through the edge. A project's notebooks (one
// Markdown, one Notebook Kit document through linkedom) become pages; an edit rebuilds by itself;
// a cell that does not compile is a problem.

import { join } from "node:path";
import { catalogWorkflows } from "@statewalker/core.host.workerd";
import { newCatalog } from "@statewalker/core.sdk";
import {
  Build,
  type BuildInfo,
  BuildStatus,
  ListProblems,
  type ProjectProblem,
} from "@statewalker/fragment.build/api";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import { FRAGMENTS, notebooksTestApp } from "./app-catalog.js";
import { startWorkerd, type Workerd } from "./hosts/workerd.js";

const RT = "alice/notebooks";
const WEB = "resource://w/web";
let w: Workerd;

beforeAll(async () => {
  w = await startWorkerd(
    join(import.meta.dirname, "hosts", "entry-workerd.ts"),
    "notebooks",
    {},
    // the catalog's Workflows on workerd's engine: builds are jobs (statewalker/statewalker-root#882)
    { workflows: catalogWorkflows(newCatalog([notebooksTestApp], FRAGMENTS)) },
  );
}, 120_000);
afterAll(() => w?.stop());

test("on workerd: notebooks become pages, rebuilt on an edit, a bad cell a problem", async () => {
  const alice = await w.login("alice");
  const created = await w.call(alice, RT, "create", {
    id: RT,
    owner: "alice",
    application: "org.statewalker.build-notebooks.tests",
    mounts: ["w"],
  });
  expect(created.status).toBe(200);
  const ok = async <T>(command: { id: string }, args: object): Promise<T> => {
    const r = await w.call<T>(alice, RT, "run", command.id, args);
    if (r.status !== 200) throw new Error(`${command.id}: ${r.status} ${r.error}`);
    return r.value as T;
  };
  const write = (uri: string, text: string) => ok(WriteFile, { uri, text });
  const read = async (uri: string) => (await ok<{ text: string }>(ReadFile, { uri })).text;
  const status = async () =>
    (await ok<{ builds: BuildInfo[] }>(BuildStatus, { project: "web" })).builds[0];
  const until = async (check: () => Promise<boolean>) => {
    for (let i = 0; i < 200 && !(await check()); i++) await new Promise((r) => setTimeout(r, 50));
    expect(await check()).toBe(true);
  };

  await write(`${WEB}/.project/manifest.json`, JSON.stringify({ name: "web" }));
  await write(`${WEB}/notebooks/a.md`, "# A\n\n```js\nconst a = 1;\n```\n");
  await write(
    `${WEB}/notebooks/kit.html`,
    '<notebook><title>K</title><script type="module">const k = 2;</script></notebook>\n',
  );
  const { builds } = await ok<{ builds: BuildInfo[] }>(Build, { project: "web" });
  expect(builds[0]).toEqual(expect.objectContaining({ state: "ok" }));
  expect(await read(`${WEB}/build/notebooks/a.html.js`)).toContain("const a = 1");
  // Notebook Kit's HTML through linkedom, in the Worker
  expect(await read(`${WEB}/build/notebooks/kit.html.js`)).toContain("const k = 2");

  await write(`${WEB}/notebooks/a.md`, "# A\n\n```js\nconst a = 2;\n```\n");
  await until(async () => (await read(`${WEB}/build/notebooks/a.html.js`)).includes("const a = 2"));
  await write(`${WEB}/notebooks/a.md`, "# A\n\n```js\nconst = ;\n```\n");
  await until(async () => (await status())?.state === "failed");
  const { problems } = await ok<{ problems: ProjectProblem[] }>(ListProblems, {});
  // no network here: that its packages stay with the CDN is a warning
  expect(problems.filter(({ severity }) => severity === "error")).toEqual([
    expect.objectContaining({ path: "notebooks/a.md", line: 4, severity: "error" }),
  ]);
}, 120_000);
