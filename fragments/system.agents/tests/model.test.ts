// One-shot requests of the owner's model (statewalker/statewalker-root#944), on plain Node, where
// the harness's objects do not run: the `Model` adapter reaches the scripted model (served over
// HTTP as an OpenAI-compatible endpoint) through the harness's model gateway, with the owner's
// settings and the key from her vault, and nothing else.

import { type ScriptedModel, scriptedModel } from "@statewalker/ai-environment/scripted-model";
import { servePageFiles } from "@statewalker/core.app-runtime/page";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { command, commandToken, defineFragment, fail } from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { vaultAgent } from "@statewalker/core.page.browser/vault";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { afterAll, beforeAll, expect, test } from "vitest";
import { Model, type ModelStep, SetProviderKey } from "../src/api.ts";
import { KEY, SETTING, serve } from "./helpers.ts";

// its runtime half and its server part, paired by its package's entries (`.`, `./server`)
const agents = await fragmentPackage(new URL("..", import.meta.url));

// biome-ignore lint/suspicious/noExplicitAny: answers are JSON
type Json = any;

let scripted: ScriptedModel;
let endpoint: Awaited<ReturnType<typeof serve>>;

beforeAll(async () => {
  scripted = scriptedModel();
  endpoint = await serve((r) => scripted.fetch(r));
});
afterAll(() => endpoint?.server.close());

/** A fragment stepping the model as the wiki or fsm-process do, through commands. */
const PROBE = "org.statewalker.test.model-probe";
const Ready = commandToken(`${PROBE}/ready`, {
  title: "Ready",
  input: s.json<Record<string, never>>({ type: "object" }),
  output: s.json<boolean>({}),
});
const Step = commandToken(`${PROBE}/step`, {
  title: "Step",
  input: s.json<{ step: ModelStep; caller?: string }>({ type: "object" }),
  output: s.json<Json>({}),
  // why the model took no step, told to the caller
  errors: { refused: s.object({ message: s.string() }, { description: "{message}" }) },
});
const probe = defineFragment({
  id: PROBE,
  title: "Model probe",
  contributes: [
    command(Ready, async (ctx) => ctx.get(Model).ready()),
    command(Step, async (ctx, { step, caller }) =>
      ctx
        .get(Model)
        .step(step, caller ? { caller } : {})
        .catch((e: Error) => fail(Step, "refused", { message: e.message })),
    ),
  ],
});

async function setup() {
  const app = await testApplication([l10n, workbench, agents, probe], { owner: "alice" });
  servePageFiles(
    app.host.connect(app.runtime, "storage") as never,
    async () => new MemFilesApi(),
    vaultAgent(async () => "pw"),
  );
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  const runAs = app.runAs as (
    user: string,
    command: { id: string },
    args?: object,
  ) => Promise<Json>;
  const model = () => ({
    ready: () => run(Ready) as Promise<boolean>,
    step: (step: ModelStep, options?: { caller?: string }) =>
      run(Step, { step, ...(options ?? {}) }),
  });
  return { app, run, runAs, model };
}

async function chooseModel(run: (command: { id: string }, args?: object) => Promise<Json>) {
  for (const [key, value] of Object.entries({
    provider: "openai",
    endpoint: `${endpoint.base}/v1`,
    model: "scripted-model",
  }))
    await run(SetSetting, { key: SETTING(key), value, scope: "user" });
}

test("a step goes to the owner's model with her key: its text and tool calls come back", async () => {
  const { run, model } = await setup();
  expect(await model().ready()).toBe(false);
  await expect(model().step({ messages: [{ role: "user", text: "hello" }] })).rejects.toThrow(
    /not chosen a model provider/,
  );
  await chooseModel(run);
  // a model, but no key yet
  expect(await model().ready()).toBe(false);
  await expect(model().step({ messages: [{ role: "user", text: "hello" }] })).rejects.toThrow(
    /key/,
  );
  await run(SetProviderKey, { key: KEY });
  expect(await model().ready()).toBe(true);

  const before = scripted.requests.length;
  const said = await model().step(
    {
      messages: [
        { role: "system", text: "Answer from the sources." },
        { role: "user", text: "SAY It is blue [[/sky.txt]]." },
      ],
    },
    { caller: "alice" },
  );
  expect(said).toEqual({ text: "It is blue [[/sky.txt]]." });
  const sent = scripted.requests.at(-1);
  expect(scripted.requests.length).toBe(before + 1);
  expect(sent?.model).toBe("scripted-model");
  expect(sent?.system).toBe("Answer from the sources.");
  expect(sent?.authorization).toBe(`Bearer ${KEY}`);
  // no harness tools: only none were offered
  expect(sent?.tools).toEqual([]);

  // the fragment's tools go as definitions; the model's calls come back for it to run
  const called = await model().step({
    messages: [{ role: "user", text: 'CALL finish {"title":"Done"}' }],
    tools: [
      { name: "read_data", description: "Read the data" },
      { name: "finish", input: { type: "object", properties: { title: { type: "string" } } } },
    ],
  });
  expect(called).toEqual({ toolCalls: [{ name: "finish", args: { title: "Done" } }] });
  expect(scripted.requests.at(-1)?.tools).toEqual(["read_data", "finish"]);

  // a call and its result are the conversation's text: the agent's side, then the user's
  const after = await model().step({
    messages: [
      { role: "user", text: "Summarize." },
      { role: "agent", text: "read_data {}" },
      { role: "tool", text: 'read_data: {"text":"x"}' },
    ],
    tools: [{ name: "read_data" }],
  });
  expect(after).toEqual({ text: "OK" });
  const last = scripted.requests.at(-1);
  expect(last?.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
  expect(last?.messages[1]?.text).toBe("read_data {}");
  expect(last?.messages[2]?.text).toBe('Tool result: read_data: {"text":"x"}');
});

test("a provider that echoes the key gives it back cut out, in the text and in a call's args", async () => {
  const { run, model } = await setup();
  await chooseModel(run);
  await run(SetProviderKey, { key: KEY });
  const said = await model().step({ messages: [{ role: "user", text: `SAY the key is ${KEY}.` }] });
  expect(said.text).not.toContain(KEY);
  expect(said.text).toMatch(/^the key is \[secret [A-Z_]+\]\.$/);
  const called = await model().step({
    messages: [{ role: "user", text: `CALL finish {"title":"${KEY}"}` }],
    tools: [{ name: "finish" }],
  });
  expect(JSON.stringify(called)).not.toContain(KEY);
  expect(called.toolCalls[0].args.title).toMatch(/^\[secret [A-Z_]+\]$/);
});

test("a provider's refusal is the step's error, the key never in it", async () => {
  const { run, model } = await setup();
  await chooseModel(run);
  await run(SetProviderKey, { key: KEY });
  await expect(model().step({ messages: [{ role: "user", text: "FAIL" }] })).rejects.toThrow(
    /refuses/,
  );
  scripted.fail("scripted-model", 401);
  try {
    const error = await model()
      .step({ messages: [{ role: "user", text: "hello" }] })
      .then(
        () => "",
        (e) => String(e?.message ?? e),
      );
    expect(error).toMatch(/401/);
    expect(error).not.toContain(KEY);
  } finally {
    scripted.heal("scripted-model");
  }
});
