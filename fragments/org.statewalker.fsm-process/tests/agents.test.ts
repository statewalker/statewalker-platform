// Agent states on the platform's agent path (statewalker/statewalker-root#789): on its own test
// application (the fragment on its `examples` set with `agents: "model"`, system.l10n,
// system.workbench and a scripted stand-in of the model provider, tests/agents/model.ts), through
// its commands. fsm.process's Summarize asks for a text, its agent state Draft runs on the
// model, through the runtime half's `ModelProxy`, and a person approves the summary.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { beforeEach, expect, test } from "vitest";
import { AnswerRequest, ID, ListRuns, OpenDebugger, OpenRun, StartRun } from "../src/api.js";
import fsmProcess from "../src/index.js";
import model, { forgetSteps, ModelSteps } from "./agents/model.js";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

const SETTINGS = { [`${ID}/library`]: "examples", [`${ID}/agents`]: "model" };

async function agentsApp(fragments = [l10n, workbench, fsmProcess, model]) {
  const app = await testApplication(fragments, { owner: "alice", settings: SETTINGS });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  return {
    app,
    run,
    runAs: app.runAs as (user: string, command: { id: string }, args?: object) => Promise<Json>,
    /** The run's history as the owner's debugger lists it (its History panel), as text. */
    async history(runId: string) {
      const t = new Subscriber("alice", await app.connect("alice"));
      await run(OpenDebugger, { run: runId });
      const panel = `fsm-debug-alice-run-${runId}-history`;
      await t.until(() => t.model(panel)?.entries);
      return JSON.stringify(t.model(panel).entries);
    },
  };
}

const SOURCE = { text: "The nightly build failed for three days.", audience: "managers" };

beforeEach(() => forgetSteps());

test("an agent state runs on the model provider through the runtime half", async () => {
  const { run } = await agentsApp();
  const started = await run(StartRun, { process: "Summarize" });
  await run(AnswerRequest, { run: started.run, key: "source", value: SOURCE });
  // Draft ran on the model: its steps read the data, wrote the summary and finished
  const steps = (await run(ModelSteps)) as Json[];
  expect(steps).toHaveLength(3);
  const [first] = steps;
  expect(first.messages[0].role).toBe("system");
  expect(first.messages.at(-1).role).toBe("user");
  expect(first.messages.at(-1).text).toContain("Summarize the text in the `source` variable");
  expect(first.tools.map((t: Json) => t.name).sort()).toEqual([
    "Read",
    "Write",
    "finish",
    "read_data",
  ]);
  // finish takes the state's declared outputs
  expect(first.tools.find((t: Json) => t.name === "finish").input.properties).toHaveProperty(
    "title",
  );
  // the tool's answer went back to the model as the conversation's next message
  expect(steps[1].messages.at(-1)).toMatchObject({ role: "tool" });
  expect(steps[1].messages.at(-1).text).toContain("managers");
  // the run waits on the review, the summary written by the model's agent
  const view = await run(OpenRun, { run: started.run });
  expect(view.surfaceId).toBeTruthy();
  const listed = ((await run(ListRuns)) as Json[]).find((r) => r.run === started.run);
  expect(listed.status).toBe("running");
  const done = await run(AnswerRequest, { run: started.run, key: "ok", value: true });
  expect(done.status).toBe("completed");
});

test("an agent's ask ends its turn; the answer resumes the call from its transcript", async () => {
  const { run } = await agentsApp();
  const started = await run(StartRun, { process: "Triage" });
  const asking = await run(AnswerRequest, {
    run: started.run,
    key: "issue",
    value: { summary: "Invoices are not sent", customer: "ACME" },
  });
  // the agent asked: the run waits on its question, the call's turn ended
  expect(asking.status).toBe("running");
  expect((await run(ModelSteps)) as Json[]).toHaveLength(2);
  const done = await run(AnswerRequest, {
    run: started.run,
    key: "agent-ask-1",
    value: { component: "billing" },
  });
  expect(done.status).toBe("completed");
  // the next turn's step held the earlier turn, the person's answer last
  const steps = (await run(ModelSteps)) as Json[];
  expect(steps).toHaveLength(3);
  const resumed = steps[2].messages as Json[];
  expect(resumed.at(-1)).toMatchObject({ role: "tool" });
  expect(resumed.at(-1).text).toMatch(/^ask: .*billing/);
  // every tool call of the earlier turn is in it, the adapter's own (here a tool it lacks) too
  expect(resumed.map((m) => m.text)).toContain("lookup_customer: error: No tool lookup_customer");
});

test("the scripted stand-ins stay the default: no step reaches the model", async () => {
  const app = await testApplication([l10n, workbench, fsmProcess, model], {
    owner: "alice",
    settings: { [`${ID}/library`]: "examples" },
  });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  const started = await run(StartRun, { process: "Summarize" });
  await run(AnswerRequest, { run: started.run, key: "source", value: SOURCE });
  expect(await run(ModelSteps)).toEqual([]);
  const done = await run(AnswerRequest, { run: started.run, key: "ok", value: true });
  expect(done.status).toBe("completed");
});

test("without a model provider in the application, the agent state fails with the reason", async () => {
  const { run, history } = await agentsApp([l10n, workbench, fsmProcess]);
  const started = await run(StartRun, { process: "Summarize" });
  const answered = await run(AnswerRequest, { run: started.run, key: "source", value: SOURCE });
  expect(answered.status).toBe("failed");
  expect(await history(started.run)).toMatch(
    /the agent failed: No model provider in this application/,
  );
});

test("an agent gets no more than its run's owner: a rule leaving them read-only stops its steps", async () => {
  const { app, run, runAs, history } = await agentsApp();
  await app.call("share", "bob", "write");
  const bobs = await runAs("bob", StartRun, { process: "Summarize" });
  await app.call("setRules", [
    { path: `fsm-process://Summarize/${bobs.run}`, mode: "read", user: "bob" },
  ]);
  // alice answers bob's run: its agent would step for bob, who may only read it now
  const answered = await run(AnswerRequest, { run: bobs.run, key: "source", value: SOURCE });
  expect(answered.status).toBe("failed");
  expect(await run(ModelSteps)).toEqual([]);
  expect(await history(bobs.run)).toMatch(/bob may not write run r0001: its agent takes no step/);
});
