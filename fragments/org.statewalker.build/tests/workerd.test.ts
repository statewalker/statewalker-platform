// The build fragment on workerd (statewalker/statewalker-root#859, statewalker-platform#344's
// host tests): its test application as a Worker (`tests/hosts/entry-workerd.ts`) under
// `workerd serve`, Durable Objects on disk, driven over HTTP through the edge. A project the
// runtime stores is built by the stand-in builder, its state in the builder's own Durable
// Object; an edit builds again by itself (the change stream); a problem comes and is read back
// after workerd restarts (every object slept), and the build resumes from that state.

import { join } from "node:path";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  Build,
  type BuildInfo,
  BuildStatus,
  ListProblems,
  type ProjectProblem,
} from "../src/api.js";
import { startWorkerd, type Workerd } from "./hosts/workerd.js";
import { UPPER } from "./stand-in.js";

const RT = "alice/build";
const SITE = "resource://w/site";
let w: Workerd;

beforeAll(async () => {
  w = await startWorkerd(join(import.meta.dirname, "hosts", "entry-workerd.ts"), "build");
}, 120_000);
afterAll(() => w?.stop());

test("on workerd: built, built again on an edit, its problems read back after a restart", async () => {
  const alice = await w.login("alice");
  const created = await w.call(alice, RT, "create", {
    id: RT,
    owner: "alice",
    application: "org.statewalker.build.tests",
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
    (await ok<{ builds: BuildInfo[] }>(BuildStatus, { project: "site" })).builds[0];
  const until = async (check: () => Promise<boolean>) => {
    for (let i = 0; i < 200 && !(await check()); i++) await new Promise((r) => setTimeout(r, 50));
    expect(await check()).toBe(true);
  };

  await write(
    `${SITE}/.project/manifest.json`,
    JSON.stringify({ name: "site", builders: [UPPER] }),
  );
  await write(`${SITE}/a.txt`, "one\n");
  const { builds } = await ok<{ builds: BuildInfo[] }>(Build, { project: "site" });
  expect(builds[0]).toEqual(expect.objectContaining({ state: "ok", output: `${SITE}/build` }));
  expect(await read(`${SITE}/build/a.txt`)).toBe("ONE\n");

  await write(`${SITE}/a.txt`, "an ERROR\n");
  await until(async () => (await status())?.state === "failed");
  await w.restart();
  // the problems are the builder instance's, read back with no build
  expect(await status()).toEqual(expect.objectContaining({ problems: 1, errors: 1 }));
  const { problems } = await ok<{ problems: ProjectProblem[] }>(ListProblems, {});
  expect(problems).toEqual([expect.objectContaining({ project: SITE, path: "a.txt", line: 1 })]);
  await write(`${SITE}/a.txt`, "two\n");
  await ok(Build, { project: "site" });
  expect(await read(`${SITE}/build/a.txt`)).toBe("TWO\n");
  expect((await status())?.state).toBe("ok");
}, 120_000);
