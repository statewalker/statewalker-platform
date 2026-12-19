// Agent states on the platform's agent path on a host of the platform (statewalker/statewalker-root
// #789), in the CI matrix (.github/workflows/ci.yml, `fsm-process agents (<host>)`):
//
//   node tests/agents/run.ts node|workerd|browser
//
// The test application (application.ts, build.ts) runs on the host through
// @statewalker/devkit.app-shell.node/hosts, driven through its runtime's commands as alice (the
// runtime's owner): fsm.process's Summarize, its agent state Draft on the model (the scripted
// stand-in of the model provider, model.ts, in the runtime half) and a person's approval; then
// Triage, whose agent asks a person, the host restarted while it waits (every object asleep), and
// the answer resuming the call from its transcript.

import assert from "node:assert/strict";
import { HOSTS, type Host, runOnHost } from "@statewalker/devkit.app-shell.node/hosts";
import { AnswerRequest, ListRuns, StartRun } from "@statewalker/fragment.fsm-process/api";
import { agentsApp } from "./application.ts";
import { app } from "./build.ts";
import { ModelSteps } from "./model.ts";

// biome-ignore lint/suspicious/noExplicitAny: the runtime's answers, untyped
type Json = any;

const RT = "alice/agents";
const AGENT_HOSTS = ["node", "workerd", "browser"] as const;

const host = process.argv[2] as Host;
if (
  !(AGENT_HOSTS as readonly string[]).includes(host) ||
  !(HOSTS as readonly string[]).includes(host)
)
  throw new Error(`Unknown host "${host}": ${AGENT_HOSTS.join(", ")}`);

await runOnHost(app, host, async (h) => {
  console.log(`\nAgent states on the model provider, through the runtime half, on ${host} (#789)`);
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: agentsApp.id });
  const run = (command: { id: string }, args: object = {}): Promise<Json> =>
    h.api("runtime", RT, "run", command.id, args);

  // Summarize: Draft runs on the model, a person approves the summary
  const summarize = await run(StartRun, { process: "Summarize" });
  await run(AnswerRequest, {
    run: summarize.run,
    key: "source",
    value: { text: "The nightly build failed for three days.", audience: "managers" },
  });
  const steps = (await run(ModelSteps)) as Json[];
  assert.equal(steps.length, 3, "Draft took three steps of the model");
  assert.deepEqual(steps[0].tools.map((t: Json) => t.name).sort(), [
    "Read",
    "Write",
    "finish",
    "read_data",
  ]);
  assert.match(steps[1].messages.at(-1).text, /^read_data: .*managers/);
  assert.equal(
    ((await run(ListRuns)) as Json[]).find((r) => r.run === summarize.run)?.status,
    "running",
  );
  const approved = await run(AnswerRequest, { run: summarize.run, key: "ok", value: true });
  assert.equal(approved.status, "completed");
  console.log(`   Summarize ${summarize.run}: Draft on the model in 3 steps, approved, completed`);

  // Triage: the agent asks, the host restarts, the answer resumes the call
  const triage = await run(StartRun, { process: "Triage" });
  const asking = await run(AnswerRequest, {
    run: triage.run,
    key: "issue",
    value: { summary: "Invoices are not sent", customer: "ACME" },
  });
  assert.equal(asking.status, "running", "the agent's question waits");
  await h.restart();
  const done = await run(AnswerRequest, {
    run: triage.run,
    key: "agent-ask-1",
    value: { component: "billing" },
  });
  assert.equal(done.status, "completed");
  const last = ((await run(ModelSteps)) as Json[]).at(-1);
  assert.match(last.messages.at(-1).text, /^ask: .*billing/, "resumed from its transcript");
  console.log(
    `   Triage ${triage.run}: the agent asked, the host restarted, the answer resumed it`,
  );
});
console.log("\nOK: every step passed");
process.exit(0);
