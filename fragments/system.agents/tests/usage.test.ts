// What the owner's model used (statewalker/statewalker-root#1187), on plain Node with the scripted
// model: each request is recorded for who made it, the fragment that asked and the model; at the
// owner's monthly limit it is refused; the owners alone see it. A chat's turns:
// tests/agents.test.ts.

import { type ScriptedModel, scriptedModel } from "@statewalker/ai-environment/scripted-model";
import { servePageFiles } from "@statewalker/core.host/page";
import { Subscriber, serverInstance } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { command, commandToken, defineFragment } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { vaultAgent } from "@statewalker/core.shell.browser/vault";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  GetModelUsage,
  Model,
  type ModelStepOptions,
  SetProviderKey,
  ShowModelUsage,
} from "../src/api.ts";
import { server } from "../src/server.ts";
import { monthOf } from "../src/usage.ts";
import { type Json, KEY, SETTING, serve } from "./helpers.ts";

const agents = await fragmentPackage(new URL("..", import.meta.url));

const PROBE = "org.statewalker.test.usage-probe";
const Ask = commandToken(`${PROBE}/ask`, {
  title: "Ask",
  input: s.json<ModelStepOptions>({ type: "object" }),
  output: s.json<Json>({}),
});
const probe = defineFragment({
  id: PROBE,
  title: "Usage probe",
  contributes: [
    command(Ask, async (ctx, options) =>
      ctx
        .get(Model)
        .step({ messages: [{ role: "user", text: "hello" }] }, options)
        .catch((e: Error) => ({ refused: e.message })),
    ),
  ],
});

let scripted: ScriptedModel;
let endpoint: Awaited<ReturnType<typeof serve>>;
beforeAll(async () => {
  scripted = scriptedModel();
  endpoint = await serve((r) => scripted.fetch(r));
});
afterAll(() => endpoint?.server.close());

async function setup() {
  const app = await testApplication([l10n, workbench, agents, probe], { owner: "alice" });
  servePageFiles(
    app.host.connect(app.runtime, "storage") as never,
    async () => new MemFilesApi(),
    vaultAgent(async () => "pw"),
  );
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  const set = (key: string, value: string, scope = "user") =>
    run(SetSetting, { key: SETTING(key), value, scope });
  await run(SetProviderKey, { key: KEY });
  await set("provider", "openai");
  await set("endpoint", `${endpoint.base}/v1`);
  await set("model", "scripted-model");
  await set("fast-model", "scripted-small");
  return { app, run, set };
}

test("each request is recorded for its member, its fragment and its model, and stays", async () => {
  const { app, run } = await setup();
  expect(await run(GetModelUsage)).toMatchObject({ tokens: 0, lines: [] });
  await run(Ask, { caller: "alice", for: PROBE });
  await run(Ask, { caller: "alice", for: PROBE });
  await run(Ask, { caller: "bob", use: "fast" });
  app.sleep();
  const { lines, tokens, limit, month } = await run(GetModelUsage);
  expect(limit).toBeUndefined();
  expect(month).toBe(new Date().toISOString().slice(0, 7));
  expect(lines).toMatchObject([
    { user: "alice", for: PROBE, model: "scripted-model", requests: 2 },
    { user: "bob", for: "", model: "scripted-small", requests: 1 },
  ]);
  for (const line of lines) {
    expect(line.input).toBeGreaterThan(0);
    expect(line.output).toBeGreaterThan(0);
  }
  expect(tokens).toBe(lines.reduce((n: number, l: Json) => n + l.input + l.output, 0));
  expect(await run(GetModelUsage, { month: "2020-01" })).toMatchObject({ tokens: 0, lines: [] });
  await expect(run(GetModelUsage, { month: "2020-13" })).rejects.toMatchObject({
    code: "invalid-input",
  });
});

test("at the monthly limit the model is not asked any more, and the refusal says why", async () => {
  const { run, set } = await setup();
  // an editor could write the workspace's setting: it counts for nothing
  await set("monthly-tokens", "1", "workspace");
  expect(await run(Ask, {})).toMatchObject({ text: "OK" });
  await set("monthly-tokens", "1");
  const before = scripted.requests.length;
  expect((await run(Ask, {})).refused).toMatch(/monthly limit .* reached: \d+ of 1 tokens/);
  expect(scripted.requests.length).toBe(before);
  // raised, it goes on
  await set("monthly-tokens", "1.5M");
  expect(await run(Ask, {})).toMatchObject({ text: "OK" });
  expect((await run(GetModelUsage)).limit).toBe(1_500_000);
  // what is no number is not taken for no limit
  await set("monthly-tokens", "a lot");
  expect((await run(Ask, {})).refused).toMatch(/"a lot" is no number of tokens/);
  expect((await run(GetModelUsage)).problem).toMatch(/"a lot"/);
  await set("monthly-tokens", "0");
  expect(await run(Ask, {})).toMatchObject({ text: "OK" });
});

test("a failed request's tokens are not lost, nor counted when there were none", async () => {
  const { run } = await setup();
  scripted.fail("scripted-model", 401);
  try {
    expect((await run(Ask, {})).refused).toMatch(/401/);
  } finally {
    scripted.heal("scripted-model");
  }
  expect((await run(GetModelUsage)).tokens).toBe(0);
});

test("an owner's view shows the month against the limit; an editor has neither view nor command", async () => {
  const { app, run, set } = await setup();
  await app.host.api("runtime", app.runtime, "share", "bob", "write").catch(() => {});
  await expect(app.runAs("bob", GetModelUsage, {})).rejects.toThrow();
  await expect(app.runAs("bob", ShowModelUsage, {})).rejects.toThrow();
  const tab = new Subscriber("alice", await app.connect("alice"));
  const { surfaceId } = await app.runAs("alice", ShowModelUsage, {});
  const model = () => tab.model(surfaceId) as Json;
  await tab.until(() => model()?.total);
  expect(model().total).toBe("Nothing was asked of the model.");
  await run(Ask, { caller: "alice", for: PROBE });
  await tab.until(() => /tokens used/.test(model().total) && model().models?.length);
  expect(model().members).toMatchObject([{ name: "alice" }]);
  expect(model().askers).toMatchObject([{ name: "Usage probe" }]);
  expect(model().models).toMatchObject([{ name: "scripted-model" }]);
  expect(model().chart.rows.some((r: Json) => r.Tokens > 0)).toBe(true);
  await set("monthly-tokens", "30");
  await tab.until(() => model().total === "15 of 30 tokens used (50%)");
  const now = model().month;
  await tab.act(surfaceId, "move", { by: -1 });
  await tab.until(() => model().month === monthOf(now, -1) && !model().models.length);
  // no month after this one
  await tab.act(surfaceId, "move", { by: 1 });
  await tab.act(surfaceId, "move", { by: 1 });
  await tab.until(() => model().month === now && model().models.length);
});

test("a turn read many times is counted once, also when it is left and settled later", async () => {
  const one = serverInstance(server, {});
  const asked = { user: "bob", for: "system.agents", model: "m" };
  const use = (input: number, requests: number) => ({ input, output: 1, cached: 0, requests });
  const used = async () =>
    ((await one.call("used", new Date().toISOString().slice(0, 7))) as Json[])[0];
  await one.call("begin", "t1", asked);
  await one.call("count", "t1", use(10, 1), false);
  await one.call("count", "t1", use(10, 1), false);
  await one.call("count", "t1", use(25, 2), false, 100);
  expect(await used()).toMatchObject({ user: "bob", input: 25, output: 1, requests: 2 });
  expect(await one.call("begun", "bob")).toEqual(["t1"]);
  expect(await one.call("begun", "alice")).toEqual([]);
  expect(await one.call("count", "t1", use(40, 3), true, 41)).toMatch(/41 of 41 tokens/);
  // ended: read once more, it is not counted again
  await one.call("count", "t1", use(40, 3), true);
  expect(await used()).toMatchObject({ input: 40, output: 1, requests: 3 });
  expect(await one.call("begun", "bob")).toEqual([]);
});

test("months follow each other over the years", () => {
  expect(monthOf("2027-01", -1)).toBe("2026-12");
  expect(monthOf("2026-12", 1)).toBe("2027-01");
});
