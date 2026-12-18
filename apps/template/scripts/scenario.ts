// The template's part of the cross-host scenario (statewalker-platform#338): what every host must do
// for its application, as an application copied from this one starts its own. Greet answers with
// the greeting setting and counts; the count survives a sleep (on the hosts in a process of their
// own, a restart); the Hello view greets the name typed in it on a subscriber connection.

import assert from "node:assert/strict";
import { Subscriber } from "@statewalker/core.app-runtime/testing";
import type { HostRun } from "@statewalker/devkit.app-shell.node/hosts";
import { CountGreetings, Greet, ShowHello } from "@statewalker/fragment.hello/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { templateApp } from "../application.ts";

const RT = "alice/template";

export async function templateScenario(
  { api, connect, restart }: Pick<HostRun, "api" | "connect" | "restart">,
  log: (line: string) => void = console.log,
) {
  const run = (command: { id: string }, args: object = {}) =>
    api("runtime", RT, "run", command.id, args);

  log("\n1. An app runtime of the template; greet answers with the greeting setting and counts");
  await api("runtime", RT, "create", { id: RT, owner: "alice", application: templateApp.id });
  assert.deepEqual(await run(Greet, { name: "Ada" }), { message: "Hello, Ada!", count: 1 });
  await run(SetSetting, { key: "org.statewalker.hello/greeting", value: "Hi" });
  assert.deepEqual(await run(Greet, { name: "Bob" }), { message: "Hi, Bob!", count: 2 });
  await assert.rejects(run(Greet, { name: "  " }), /1 to 100/);
  log("   greeted Ada and Bob; a blank name refused");

  log("\n2. Sleep: the count is kept in the fragment's instance");
  await restart();
  assert.deepEqual(await run(CountGreetings), { count: 2, last: "Bob" });
  log("   2 greetings, the last Bob");

  log("\n3. The Hello view, on a subscriber connection");
  const tab = new Subscriber("tab", await connect(RT));
  const { surfaceId } = await run(ShowHello);
  await tab.until(() => tab.model(surfaceId)?.labels);
  await tab.write(surfaceId, "/name", "Grace");
  assert.deepEqual(await tab.act(surfaceId, "greet"), { ok: true });
  await tab.until(() => tab.model(surfaceId).message === "Hi, Grace!");
  await tab.until(() => tab.model(surfaceId).count === "Greetings so far: 3");
  log("   typed Grace in the view: Hi, Grace! (3 greetings)");
}
