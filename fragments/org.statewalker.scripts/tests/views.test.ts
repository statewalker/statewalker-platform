// The Scripts view through a member's connection, inside workerd: it runs a script, is read again as
// the run moves on, and stops moving once the run has ended.

import { Subscriber } from "@statewalker/core.host/testing";
import { testHost } from "@statewalker/core.host.node/testing";
import { expect, test } from "vitest";
import { ShowScripts } from "../src/api.js";
import { start } from "./app.js";

test.runIf(testHost === "workerd")("a script run from the view, its input typed", async () => {
  const { app, make } = await start({
    "greet.ts":
      "export default (input) => { console.log(typeof input); return ['hi', input]; };\n",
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
