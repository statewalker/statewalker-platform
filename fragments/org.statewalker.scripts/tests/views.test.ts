// The Scripts view through a member's connection, inside workerd: it runs a script, is read again as
// the run moves on, and stops moving once the run has ended.

import { Subscriber } from "@statewalker/core.host/testing";
import { testHost } from "@statewalker/core.host.node/testing";
import { WriteFile } from "@statewalker/system.files/api";
import { dialogsView } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { ID, RunFile, ShowAccess, ShowData, ShowScripts } from "../src/api.js";
import { SITE, start, WorkOn } from "./app.js";

test.runIf(testHost === "workerd")("a script run from the view, its input typed", async () => {
  const { app, make } = await start({
    "greet.ts": "export default (input) => { console.log(typeof input); return ['hi', input]; };\n",
  });
  await make();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await app.run(ShowScripts);
  await tab.until(() => tab.model(surfaceId)?.file === "greet.ts");
  expect(tab.model(surfaceId)).toMatchObject({ title: "Scripts", host: "on", run: null });
  await tab.act(surfaceId, "run", { file: "greet.ts", input: "ada" });
  await tab.act(surfaceId, "run", { file: "greet.ts", input: '{"n":1}' });
  for (let i = 0; i < 50 && tab.model(surfaceId).run?.state !== "ok"; i++) {
    await new Promise((r) => setTimeout(r, 50));
    await tab.act(surfaceId, "show", {});
  }
  const { run, runs, stale } = tab.model(surfaceId);
  expect(run).toMatchObject({ answer: '["hi",{"n":1}]', log: [{ text: "object" }] });
  expect(runs).toHaveLength(2);
  // the runs were announced
  expect(stale).toBeGreaterThan(0);
  // reading the view moves nothing on: its panel would read it for ever
  await tab.act(surfaceId, "show", {});
  await new Promise((r) => setTimeout(r, 300));
  expect(tab.model(surfaceId).stale).toBe(stale);
});

// the archive holds an esbuild of its own, which these tests do not set up
test.skipIf(testHost === "archive")(
  "a project nobody built yet is told so in the view, and built from it",
  async () => {
    const { app } = await start({ "greet.ts": "export default () => 1;\n" });
    const tab = new Subscriber("tab", await app.connect());
    const { surfaceId } = await app.run(ShowScripts, { project: "tools" });
    await tab.until(() => tab.model(surfaceId)?.project === SITE);
    await tab.until(() => tab.model(surfaceId).build === "none");
    await tab.act(surfaceId, "build", {});
    await tab.until(() => tab.model(surfaceId).file === "greet.ts");
    expect(tab.model(surfaceId).build).toBe("");
  },
);

test.runIf(testHost === "workerd")(
  "the Data view: a query, a refusal, and a run read again",
  async () => {
    const { app, make, on } = await start({
      "add.ts":
        'export default (n, { sql }) => sql.batch(["create table if not exists t (n)", ["insert into t values (?)", n]]);\n',
    });
    await make();
    await on.runScript({ file: "add.ts", input: 1 });
    const tab = new Subscriber("tab", await app.connect());
    const { surfaceId } = await app.run(ShowData);
    await tab.until(() => tab.model(surfaceId)?.tables?.length);
    expect(tab.model(surfaceId)).toMatchObject({
      title: "Scripts' data",
      tables: [{ name: "t", columns: ["n"], rows: 1 }],
    });
    await tab.act(surfaceId, "query", { sql: "select n from t" });
    expect(tab.model(surfaceId).answer).toMatchObject({ columns: ["n"], rows: [{ n: 1 }] });
    await tab.act(surfaceId, "query", { sql: "delete from t" });
    expect(tab.model(surfaceId).error).toMatch(/This statement writes/);
    await tab.act(surfaceId, "change", { sql: "insert into t values (2)" });
    expect(tab.model(surfaceId)).toMatchObject({ error: "", tables: [{ rows: 2 }] });
    const { stale } = tab.model(surfaceId);
    await on.runScript({ file: "add.ts", input: 3 });
    await tab.until(() => tab.model(surfaceId).stale > stale);
    // erased only once the person said so
    const erase = async (choice: string) => {
      const dialogs = dialogsView("alice");
      const before = tab.model(dialogs)?.dialog?.id;
      const erased = tab.act(surfaceId, "erase", {});
      const asked = () => tab.model(dialogs)?.dialog;
      await tab.until(() => asked() && asked().id !== before);
      expect(asked().title).toContain("tools");
      await tab.act(dialogs, "answer", { id: asked().id, choice });
      await erased;
    };
    await erase("cancel");
    expect(tab.model(surfaceId).tables).toHaveLength(1);
    await erase("yes");
    expect(tab.model(surfaceId)).toMatchObject({ tables: [], error: "" });
  },
);

test.runIf(testHost === "workerd")(
  "Run Script builds the file in front first, and takes the script of the Scripts view when a panel is in front",
  async () => {
    const { app, write, make } = await start({ "one.ts": "export default () => 1;\n" });
    const tab = new Subscriber("tab", await app.connect());
    // no file in front, none chosen: it says what to do, with no empty name
    await expect(app.run(RunFile)).rejects.toThrow(/Open a script to run it/);
    // never built: built now
    const { surfaceId } = await app.run(RunFile, { uri: `${SITE}/one.ts` });
    const answer = () => tab.model(surfaceId)?.run?.answer;
    const again = async (wanted: string) => {
      for (let i = 0; i < 50 && answer() !== wanted; i++) {
        await new Promise((r) => setTimeout(r, 50));
        await tab.act(surfaceId, "show", {});
      }
      expect(answer()).toBe(wanted);
    };
    await again("1");
    // edited, then run again from the Scripts view that took its place
    await write("one.ts", "export default () => 2;\n");
    await app.run(RunFile);
    await again("2");
    // files that do not build: it says so
    await write("one.ts", "export default () => {;\n");
    await app.run(RunFile);
    await tab.until(() => /have errors/.test(tab.model(surfaceId).error));
    await again("2");
    expect(await make()).not.toEqual([]);
  },
);

test.runIf(testHost === "workerd")(
  "the three views follow the project their member works in, and move nobody else's",
  async () => {
    const { app, make } = await start({ "one.ts": "export default () => 1;\n" });
    await make();
    const OTHER = "resource://w/site";
    const manifest = JSON.stringify({ name: "site", natures: [ID] });
    await app.run(WriteFile, { uri: `${OTHER}/.project/manifest.json`, text: manifest });
    const workOn = (project: string, user = "alice") => app.run(WorkOn, { user, project });
    const tab = new Subscriber("tab", await app.connect());
    const ids: string[] = [];
    for (const show of [ShowScripts, ShowData, ShowAccess])
      ids.push((await app.run(show, { project: "tools" })).surfaceId);
    for (const id of ids) await tab.until(() => tab.model(id)?.project === SITE);
    // the panel asks for this once `current` is no longer what it was read on
    const follow = async () => {
      for (const id of ids) {
        await tab.until(() => tab.model(id).current !== tab.model(id).seen);
        await tab.act(id, "show", { follow: true });
      }
    };
    await workOn(OTHER);
    await follow();
    for (const id of ids) expect(tab.model(id)).toMatchObject({ project: OTHER, seen: OTHER });
    // one without scripts: they stay
    await workOn("resource://w/plain");
    await follow();
    for (const id of ids) expect(tab.model(id).project).toBe(OTHER);
    // another member's choice is theirs
    await workOn(SITE, "bob");
    // picking a project in one of them makes it the one worked in
    await tab.act(ids[1] as string, "show", { project: SITE });
    expect(await app.run(WorkOn, { user: "alice" })).toEqual({ project: SITE });
    await tab.until(() => tab.model(ids[0] as string).current === SITE);
    expect(tab.model(ids[1] as string)).toMatchObject({ project: SITE, seen: SITE });
  },
);
