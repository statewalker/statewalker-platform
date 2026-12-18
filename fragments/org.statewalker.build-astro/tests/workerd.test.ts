// The Astro builder on workerd (statewalker/statewalker-root#859, statewalker-platform#344's host
// tests): its test application as a Worker (`tests/hosts/entry-workerd.ts`) under `workerd serve`,
// driven over HTTP through the edge. workerd evaluates no code (no `data:` import, no `new
// Function`), which Astro's config needs, and the platform's hosts give no Worker Loader: an
// Astro project's build fails with that one problem, at its config, and writes nothing.

import { join } from "node:path";
import {
  Build,
  type BuildInfo,
  ListProblems,
  type ProjectProblem,
} from "@statewalker/fragment.build/api";
import { StatFile, WriteFile } from "@statewalker/system.files/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import { ID } from "../src/api.js";
import { startWorkerd, type Workerd } from "./hosts/workerd.js";

const RT = "alice/astro";
const SITE = "resource://w/site";
let w: Workerd;

beforeAll(async () => {
  w = await startWorkerd(join(import.meta.dirname, "hosts", "entry-workerd.ts"), "astro");
}, 120_000);
afterAll(() => w?.stop());

test("on workerd: an Astro site is refused with one clear problem, nothing written", async () => {
  const alice = await w.login("alice");
  expect(
    (
      await w.call(alice, RT, "create", {
        id: RT,
        owner: "alice",
        application: "org.statewalker.build-astro.tests",
        mounts: ["w"],
      })
    ).status,
  ).toBe(200);
  const ok = async <T>(command: { id: string }, args: object): Promise<T> => {
    const r = await w.call<T>(alice, RT, "run", command.id, args);
    if (r.status !== 200) throw new Error(`${command.id}: ${r.status} ${r.error}`);
    return r.value as T;
  };
  await ok(WriteFile, {
    uri: `${SITE}/.project/manifest.json`,
    text: JSON.stringify({ name: "site" }),
  });
  await ok(WriteFile, { uri: `${SITE}/astro.config.mjs`, text: "export default {};\n" });
  await ok(WriteFile, { uri: `${SITE}/src/pages/index.astro`, text: "<h1>Hi</h1>\n" });
  const { builds } = await ok<{ builds: BuildInfo[] }>(Build, { project: "site" });
  expect(builds[0]).toEqual(expect.objectContaining({ builder: ID, state: "failed", errors: 1 }));
  const { problems } = await ok<{ problems: ProjectProblem[] }>(ListProblems, {});
  expect(problems).toEqual([
    expect.objectContaining({
      path: "astro.config.mjs",
      message: expect.stringMatching(/evaluates no code/),
    }),
  ]);
  expect(
    (await ok<{ exists: boolean }>(StatFile, { uri: `${SITE}/build/server/entry.mjs` })).exists,
  ).toBe(false);
}, 120_000);
