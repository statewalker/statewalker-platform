// The versions of a project's scripts, inside workerd (statewalker/statewalker-root#1149): each good
// build is one; saving puts it in use, or a command does; an earlier one is put in use again.

import { testHost } from "@statewalker/core.host.node/testing";
import { Commit, Init, Stage } from "@statewalker/fragment.git/api";
import { ReadFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { KEPT_VERSIONS } from "../src/api.js";
import { KeptCommits, SITE, start } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");

const until = async <T>(read: () => Promise<T | undefined>): Promise<T> => {
  for (let i = 0; i < 200; i++) {
    const value = await read();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("timed out");
};
const says = (n: number) => `export default () => ${n};\n`;

inWorkerd("an earlier version is put in use again, until the next change", async () => {
  const { write, make, on } = await start({ "a.ts": says(1) });
  const answer = async () => (await on.runScript({ file: "a.ts" })).answer;
  await make();
  await write("a.ts", says(2));
  await make();
  const { deploy, versions } = await on.listVersions({});
  expect(deploy).toBe("save");
  expect(versions.map((v) => v.used)).toEqual([true, false]);
  const first = versions[1]?.id ?? "";
  expect(await on.useVersion({ version: first })).toMatchObject({ id: first, used: true });
  expect(await answer()).toBe("1");
  // the same code built again puts nothing in use
  await write("a.ts", `${says(2)}// the same\n`);
  await make();
  expect(await answer()).toBe("1");
  await write("a.ts", says(3));
  await make();
  expect(await answer()).toBe("3");
  await expect(on.useVersion({ version: "none" })).rejects.toMatchObject({ code: "no-version" });
});

inWorkerd("deployed by hand, saving does not change what runs", async () => {
  const { app, write, make, on } = await start({ "a.ts": says(1) });
  const answer = async () => (await on.runScript({ file: "a.ts" })).answer;
  expect(await on.setDeploy({ deploy: "hand" })).toEqual({ deploy: "hand" });
  await make();
  await expect(answer()).rejects.toMatchObject({ code: "not-used" });
  await on.useVersion({});
  expect(await answer()).toBe("1");
  await write("a.ts", says(2));
  await make();
  expect(await answer()).toBe("1");
  expect((await on.listVersions({})).versions.map((v) => v.used)).toEqual([false, true]);
  // the rest of the manifest stays
  const manifest = await app.run(ReadFile, { uri: `${SITE}/.project/manifest.json` });
  expect(JSON.parse((manifest as { text: string }).text)).toMatchObject({
    name: "tools",
    scripts: { deploy: "hand" },
  });
  // from now on the newest is in use
  await on.setDeploy({ deploy: "save" });
  expect(await answer()).toBe("2");
});

inWorkerd("a run in progress finishes on its version", async () => {
  const { write, make, on } = await start({
    // it ends once "go.ts" ran
    "a.ts": `import { n } from "./lib/n.ts";
export default async (_, { blobs }) => {
  while (!(await blobs.get("go"))) await new Promise((r) => setTimeout(r, 50));
  return n;
};
`,
    "go.ts": 'export default (_, { blobs }) => blobs.put("go", "yes");\n',
    "lib/n.ts": "export const n = 10;\n",
  });
  await make();
  const run = on.runScript({ file: "a.ts" });
  await until(async () => ((await on.listRuns({})).runs.length ? true : undefined));
  await write("lib/n.ts", "export const n = 20;\n");
  await make();
  expect((await on.listRuns({})).runs[0]?.state).toBe("running");
  await on.runScript({ file: "go.ts" });
  expect(await on.runScript({ file: "a.ts" })).toMatchObject({ answer: "20" });
  expect(await run).toMatchObject({ answer: "10" });
});

inWorkerd("the last versions are kept, and the one in use whatever its age", async () => {
  const { write, make, on } = await start({ "a.ts": says(0) });
  await make();
  await on.setDeploy({ deploy: "hand" });
  for (let i = 1; i <= KEPT_VERSIONS + 1; i++) {
    await write("a.ts", says(i));
    await make();
  }
  const { versions } = await on.listVersions({});
  expect(versions).toHaveLength(KEPT_VERSIONS + 1);
  expect(versions.at(-1)?.used).toBe(true);
  expect(await on.runScript({ file: "a.ts" })).toMatchObject({ answer: "0" });
  await on.useVersion({});
  await write("a.ts", says(100));
  await make();
  expect((await on.listVersions({})).versions).toHaveLength(KEPT_VERSIONS);
});

inWorkerd("a version has the git commit of its files once nothing else is changed", async () => {
  const { app, write, make, on } = await start({ "a.ts": says(1) });
  await make();
  await app.run(Init, { project: SITE });
  const commit = async () => {
    await app.run(Stage, { project: SITE, paths: ["a.ts", ".project/manifest.json"] });
    return (await app.run(Commit, { project: SITE, message: "a version" })).id;
  };
  const id = await commit();
  const newest = async () => (await on.listVersions({})).versions[0];
  expect(await until(async () => (await newest())?.commit)).toBe(id);
  await write("a.ts", says(2));
  await make();
  expect((await newest())?.commit).toBeUndefined();
  const next = await commit();
  // heard from git alone: no one lists them, which would look for the commit
  const kept = async () => (await app.run(KeptCommits, {})).commits;
  await until(async () => (await kept())[0]);
  expect(await kept()).toEqual([next, id]);
});
