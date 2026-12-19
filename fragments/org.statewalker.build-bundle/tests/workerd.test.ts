// The server bundle builder on workerd (statewalker/statewalker-root#859, statewalker-platform
// #344's host tests): its test application as a Worker (`tests/hosts/entry-workerd.ts`, esbuild's
// WASM a module of the Worker) under `workerd serve`, Durable Objects on disk, driven over HTTP
// through the edge. A project the runtime stores is bundled; an edit of an imported file bundles
// it again by itself; an error is a problem at its line.

import { createRequire } from "node:module";
import { join } from "node:path";
import { catalogWorkflows } from "@statewalker/core.host.workerd";
import { newCatalog } from "@statewalker/core.kernel";
import {
  Build,
  type BuildInfo,
  BuildStatus,
  ListProblems,
  type ProjectProblem,
} from "@statewalker/fragment.build/api";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import { ID } from "../src/api.js";
import { bundleTestApp, FRAGMENTS } from "./app-catalog.js";
import { startWorkerd, type Workerd } from "./hosts/workerd.js";

const RT = "alice/bundle";
const API = "resource://w/api";
const require = createRequire(import.meta.url);
let w: Workerd;

beforeAll(async () => {
  w = await startWorkerd(
    join(import.meta.dirname, "hosts", "entry-workerd.ts"),
    "bundle",
    {
      "esbuild-wasm/esbuild.wasm": require.resolve("esbuild-wasm/esbuild.wasm"),
    },
    // the catalog's Workflows on workerd's engine: builds are jobs (statewalker/statewalker-root#882)
    { workflows: catalogWorkflows(newCatalog([bundleTestApp], FRAGMENTS)) },
  );
}, 120_000);
afterAll(() => w?.stop());

test("on workerd: bundled with esbuild-wasm, bundled again on an edit, an error as a problem", async () => {
  const alice = await w.login("alice");
  const created = await w.call(alice, RT, "create", {
    id: RT,
    owner: "alice",
    application: "org.statewalker.build-bundle.tests",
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
    (await ok<{ builds: BuildInfo[] }>(BuildStatus, { project: "api" })).builds[0];
  const until = async (check: () => Promise<boolean>) => {
    for (let i = 0; i < 200 && !(await check()); i++) await new Promise((r) => setTimeout(r, 50));
    expect(await check()).toBe(true);
  };

  await write(
    `${API}/.project/manifest.json`,
    JSON.stringify({ name: "api", builders: [{ id: ID, entry: "src/worker.ts" }] }),
  );
  await write(
    `${API}/src/worker.ts`,
    'import { greet } from "./greet.ts";\nexport default { fetch: () => new Response(greet("workerd")) };\n',
  );
  await write(
    `${API}/src/greet.ts`,
    "export const greet = (who: string): string => 'hello, ' + who;\n",
  );
  const { builds } = await ok<{ builds: BuildInfo[] }>(Build, { project: "api" });
  expect(builds[0]).toEqual(expect.objectContaining({ state: "ok", problems: 0 }));
  expect(await read(`${API}/build/worker.js`)).toContain("hello, ");

  await write(
    `${API}/src/greet.ts`,
    "export const greet = (who: string): string => 'bonjour, ' + who;\n",
  );
  await until(async () => (await read(`${API}/build/worker.js`)).includes("bonjour"));

  await write(`${API}/src/greet.ts`, "export const greet = (who: string): string =>\n  'x' +;\n");
  await until(async () => (await status())?.state === "failed");
  const { problems } = await ok<{ problems: ProjectProblem[] }>(ListProblems, {});
  expect(problems).toEqual([
    expect.objectContaining({ path: "src/greet.ts", line: 2, severity: "error" }),
  ]);
}, 120_000);
