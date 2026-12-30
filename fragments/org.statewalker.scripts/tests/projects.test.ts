// Projects of scripts as a whole, inside workerd (statewalker/statewalker-root#1154): one made from
// the template runs; one whose folder is renamed or moved keeps what it has, and leaves nothing to
// another made in its place; a copy takes the data when asked.

import { testHost } from "@statewalker/core.host.node/testing";
import { instanceName } from "@statewalker/core.sdk";
import { ListProblems } from "@statewalker/fragment.build/api";
import { Duplicate, Move, ReadFile, Rename, WriteFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { ID } from "../src/api.js";
import { projectKey } from "../src/scripts.js";
import { SITE, start } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");

const KEEP = `export default async (n, { sql, blobs, vars, files }) => {
  await sql("create table if not exists t (n)");
  await sql("insert into t values (?)", n);
  await blobs.put("last", String(n));
  const wrote = await files.write("out/n.txt", String(n)).then(() => true, () => false);
  return { all: (await sql("select n from t")).map((r) => r.n), word: vars.WORD ?? null, wrote };
};
`;

inWorkerd("the template makes a project that runs, its schedule paused", async () => {
  const { app, on } = await start({});
  const made = await on.newProject({ uri: "resource://w", name: "mine" });
  expect(made).toEqual({ project: "resource://w/mine" });
  expect(await app.run(ListProblems, { project: "mine" })).toEqual({ problems: [] });
  const listed = await on.listScripts({ project: "mine" });
  expect(listed.scripts.map((s) => s.file)).toEqual(["digest.ts", "main.ts"]);
  expect(listed).toMatchObject({
    page: "main.ts",
    schedules: [{ file: "digest.ts", every: "0 8 * * *", on: false }],
  });
  const digest = await on.runScript({ project: "mine", file: "digest.ts" });
  expect(digest).toMatchObject({ state: "ok", answer: "[]" });
  await on.changeData({ project: "mine", sql: "insert into notes values ('tea', 5)" });
  const next = await on.runScript({ project: "mine", file: "digest.ts", input: { lastRunAt: 4 } });
  expect(next.answer).toBe('["tea"]');

  await expect(on.newProject({ uri: "resource://w", name: "mine" })).rejects.toMatchObject({
    code: "exists",
  });
  for (const name of ["", ".git", "a/b"])
    await expect(on.newProject({ uri: "resource://w", name })).rejects.toMatchObject({
      code: "not-a-name",
    });
  await app.call("share", "carol", "viewer");
  await expect(
    app.runAs("carol", `${ID}/new-project`, { uri: "resource://w", name: "hers" }),
  ).rejects.toMatchObject({ status: 403 });
});

inWorkerd(
  "a project renamed or moved keeps its data, variables, grant, runs and schedules",
  async () => {
    const { app, make, on } = await start({ "keep.ts": KEEP });
    expect(await make()).toEqual([]);
    await on.setVariable({ name: "WORD", value: "é" });
    await on.setGrant({ folder: "out" });
    await on.setSchedule({ file: "keep.ts", every: "1 day" });
    const first = await on.runScript({ file: "keep.ts", input: 1 });
    expect(first.answer).toBe('{"all":[1],"word":"é","wrote":true}');

    await app.run(Rename, { uri: SITE, name: "renamed" });
    const there = "resource://w/renamed";
    const listed = await on.listScripts({ project: there });
    expect(listed.schedules).toMatchObject([{ file: "keep.ts", on: true }]);
    expect((await on.listRuns({ project: there })).runs.map((r) => r.id)).toEqual([first.id]);
    const second = await on.runScript({ project: there, file: "keep.ts", input: 2 });
    expect(second.answer).toBe('{"all":[1,2],"word":"é","wrote":true}');
    expect(await app.run(ReadFile, { uri: `${there}/out/n.txt` })).toMatchObject({ text: "2" });

    // another project where it was has nothing of it, and its alarm is not the first one's
    await app.run(WriteFile, {
      uri: `${SITE}/.project/manifest.json`,
      text: JSON.stringify({ name: "other", natures: [ID] }),
    });
    expect(await on.listData({ project: SITE })).toEqual({ tables: [], blobs: [] });
    expect(await on.listVariables({ project: SITE })).toEqual({ variables: [] });
    expect((await on.readGrant({ project: SITE })).grant).toEqual({ commands: [] });
    expect((await on.listScripts({ project: SITE })).schedules).toEqual([]);

    // with the folder it is in, and once more
    await app.run(WriteFile, { uri: "resource://w/work/a.txt", text: "" });
    await app.run(Move, { from: there, to: "resource://w/work" });
    await app.run(Rename, { uri: "resource://w/work", name: "done" });
    const last = "resource://w/done/renamed";
    expect((await on.listData({ project: last })).tables).toMatchObject([{ name: "t", rows: 2 }]);
    expect((await on.listVariables({ project: last })).variables).toHaveLength(1);

    // what an instance left behind asks finds no schedule of the project there now
    const key = await projectKey(SITE);
    const lost = app.host.api(
      ...(["fragment", instanceName(app.runtime, ID, key), "invoke", app.runtime, ID] as const),
      ...["alarm", [], undefined, key],
    );
    await lost;
    expect((await on.listScripts({ project: last })).schedules).toMatchObject([{ on: true }]);
  },
);

inWorkerd(
  "a copy of a project starts with no data, and takes the first one's when asked",
  async () => {
    const { app, make, on } = await start({ "keep.ts": KEEP });
    await make();
    await on.setSchedule({ file: "keep.ts", every: "1 day" });
    await on.runScript({ file: "keep.ts", input: 1 });
    const { uri } = await app.run(Duplicate, { uri: SITE });
    expect(await on.listData({ project: uri })).toEqual({ tables: [], blobs: [] });
    expect((await on.listScripts({ project: uri })).schedules).toMatchObject([{ on: false }]);
    expect(await on.copyData({ project: uri, from: SITE })).toEqual({
      tables: [{ name: "t", columns: ["n"], rows: 1 }],
      blobs: [expect.objectContaining({ key: "last", size: 1 })],
    });
    // apart from then on
    await on.changeData({ project: uri, sql: "delete from t" });
    expect((await on.listData({ project: SITE })).tables[0]?.rows).toBe(1);
    await expect(on.copyData({ project: uri, from: SITE })).rejects.toMatchObject({
      code: "has-data",
    });
    await expect(on.copyData({ project: uri, from: "none" })).rejects.toMatchObject({
      code: "not-found",
    });
  },
);
