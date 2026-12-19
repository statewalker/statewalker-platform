// The client modules builder on workerd (statewalker/statewalker-root#859, statewalker-platform
// #344's host tests): its test application as a Worker (`tests/hosts/entry-workerd.ts`) under
// `workerd serve`, Durable Objects on disk, driven over HTTP through the edge. A web page the
// runtime stores is transformed; an edit transforms it again by itself; a syntax error is a
// problem.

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
import { FRAGMENTS, modulesTestApp } from "./app-catalog.js";
import { startWorkerd, type Workerd } from "./hosts/workerd.js";

const RT = "alice/modules";
const WEB = "resource://w/web";
let w: Workerd;

beforeAll(async () => {
  w = await startWorkerd(
    join(import.meta.dirname, "hosts", "entry-workerd.ts"),
    "modules",
    {},
    // the catalog's Workflows on workerd's engine: builds are jobs (statewalker/statewalker-root#882)
    { workflows: catalogWorkflows(newCatalog([modulesTestApp], FRAGMENTS)) },
  );
}, 120_000);
afterAll(() => w?.stop());

test("on workerd: transformed, transformed again on an edit, a syntax error as a problem", async () => {
  const alice = await w.login("alice");
  const created = await w.call(alice, RT, "create", {
    id: RT,
    owner: "alice",
    application: "org.statewalker.build-modules.tests",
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
  await write(`${WEB}/index.html`, '<script type="module" src="./main.js"></script>\n');
  await write(`${WEB}/main.ts`, 'import { x } from "./x.ts";\nexport const y: number = x;\n');
  await write(`${WEB}/x.ts`, "export const x: number = 1;\n");
  const { builds } = await ok<{ builds: BuildInfo[] }>(Build, { project: "web" });
  expect(builds[0]).toEqual(expect.objectContaining({ state: "ok" }));
  expect(await read(`${WEB}/build/main.js`)).toContain('from "./x.js"');

  await write(`${WEB}/x.ts`, "export const x: number = 2;\n");
  await until(async () => (await read(`${WEB}/build/x.js`)).includes("= 2"));
  await write(`${WEB}/x.ts`, "export const x: number = ;\n");
  await until(async () => (await status())?.state === "failed");
  const { problems } = await ok<{ problems: ProjectProblem[] }>(ListProblems, {});
  expect(problems).toEqual([expect.objectContaining({ path: "x.ts", line: 1, severity: "error" })]);
}, 120_000);
