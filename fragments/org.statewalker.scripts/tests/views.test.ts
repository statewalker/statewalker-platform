// The Scripts view through a member's connection, inside workerd: it runs a script, is read again as
// the run moves on, and stops moving once the run has ended.

import { Subscriber } from "@statewalker/core.host/testing";
import { testHost } from "@statewalker/core.host.node/testing";
import { dialogsView } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { ShowData, ShowScripts } from "../src/api.js";
import { start } from "./app.js";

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
