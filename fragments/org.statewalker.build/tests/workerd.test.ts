// The build fragment on workerd (statewalker/statewalker-root#859, statewalker-platform#344's
// host tests): its test application as a Worker (`tests/hosts/entry-workerd.ts`) under
// `workerd serve`, Durable Objects on disk, driven over HTTP through the edge. A project the
// runtime stores is built by the stand-in builder, its state in the builder's own Durable
// Object; an edit builds again by itself (the change stream); a problem comes and is read back
// after workerd restarts (every object slept), and the build resumes from that state. A build is
// a job on workerd's Workflows engine (statewalker/statewalker-root#882): one interrupted by a
// restart of workerd resumes by itself from its last completed task.

import { join } from "node:path";
import { catalogWorkflows } from "@statewalker/core.host.workerd";
import { newCatalog } from "@statewalker/core.kernel";
import { ReadFile, StatFile, WriteFile } from "@statewalker/system.files/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  Build,
  type BuildInfo,
  BuildStatus,
  ListProblems,
  type ProjectProblem,
} from "../src/api.js";
import { buildTestApp, FRAGMENTS } from "./app-catalog.js";
import { startWorkerd, type Workerd } from "./hosts/workerd.js";
import { UPPER } from "./stand-in.js";

const RT = "alice/build";
const SITE = "resource://w/site";
let w: Workerd;

beforeAll(async () => {
  w = await startWorkerd(
    join(import.meta.dirname, "hosts", "entry-workerd.ts"),
    "build",
    {},
    { workflows: catalogWorkflows(newCatalog([buildTestApp], FRAGMENTS)) },
  );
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

test("on workerd: a build interrupted by a restart resumes from its last completed task", async () => {
  const rt = "alice/build-restart";
  const alice = await w.login("alice");
  expect(
    (
      await w.call(alice, rt, "create", {
        id: rt,
        owner: "alice",
        application: buildTestApp.id,
        mounts: ["w"],
      })
    ).status,
  ).toBe(200);
  const ok = async <T>(command: { id: string }, args: object): Promise<T> => {
    const r = await w.call<T>(await w.login("alice"), rt, "run", command.id, args);
    if (r.status !== 200) throw new Error(`${command.id}: ${r.status} ${r.error}`);
    return r.value as T;
  };
  const site = "resource://w/site";
  const files = ["a.txt", "b.txt", "c.txt", "d.txt"];
  /** The outputs built, with when they were written. */
  const built = async () => {
    const out = new Map<string, number>();
    for (const f of files) {
      const s = await ok<{ exists: boolean; mtime?: number }>(StatFile, {
        uri: `${site}/build/${f}`,
      });
      if (s.exists) out.set(f, Number(s.mtime));
    }
    return out;
  };
  const until = async (check: () => Promise<boolean>, ms = 60_000) => {
    for (const end = Date.now() + ms; !(await check()) && Date.now() < end; )
      await new Promise((r) => setTimeout(r, 100));
    expect(await check()).toBe(true);
  };

  // each task waits a while: a build long enough to restart workerd in the middle of
  await ok(WriteFile, {
    uri: `${site}/.project/manifest.json`,
    text: JSON.stringify({ name: "site", builders: [{ id: UPPER, delay: 700 }] }),
  });
  for (const f of files) await ok(WriteFile, { uri: `${site}/${f}`, text: `${f}\n` });
  // the Build the restart cuts off answers nothing; its job goes on without it
  void w.call(alice, rt, "run", Build.id, { project: "site" }).catch(() => {});
  let before = new Map<string, number>();
  await until(async () => {
    before = await built();
    return before.size >= 2;
  });
  await w.restart();
  // nobody asks again: the job resumes by itself after the restart
  let after = new Map<string, number>();
  await until(async () => {
    after = await built();
    return after.size === files.length;
  });
  // the tasks done before the restart did not run again (at most the one in flight did)
  const kept = [...before].filter(([f, at]) => after.get(f) === at);
  expect(kept.length).toBeGreaterThanOrEqual(before.size - 1);
  for (const f of files)
    expect(await ok<{ text: string }>(ReadFile, { uri: `${site}/build/${f}` })).toEqual(
      expect.objectContaining({ text: `${f.toUpperCase()}\n` }),
    );
  const { problems } = await ok<{ problems: ProjectProblem[] }>(ListProblems, { project: "site" });
  expect(problems).toEqual([]);
}, 180_000);
