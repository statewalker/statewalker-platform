// The template's part of the cross-host scenario (statewalker-platform#338): what every host must do
// for its application, as an application copied from this one starts its own. Greet answers with
// the greeting setting and counts; the count survives a sleep (on the hosts in a process of their
// own, a restart); the Hello view greets the name typed in it on a subscriber connection; a
// greeting later is a job, the fragment's Workflow, which a restart while it waits does not stop
// and which greets once (statewalker/statewalker-root#879).

import assert from "node:assert/strict";
import { Subscriber } from "@statewalker/core.app-runtime/testing";
import type { HostRun } from "@statewalker/devkit.app-shell.node/hosts";
import {
  CountGreetings,
  Greet,
  GreetingJob,
  GreetLater,
  ShowHello,
} from "@statewalker/fragment.hello/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { templateApp } from "../application.ts";

const RT = "alice/template";

export async function templateScenario(
  {
    api,
    connect,
    restart,
    host,
  }: Pick<HostRun, "api" | "connect" | "restart"> & Partial<Pick<HostRun, "host">>,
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

  log("\n4. A greeting later is a job (a Workflow); a restart while it waits does not stop it");
  const { job } = (await run(GreetLater, { name: "Lin", seconds: 3 })) as { job: string };
  // `wrangler dev` runs Workflows on Miniflare's own engine, which does not resume an instance
  // after wrangler restarts (Cloudflare's own Workflows do): there the job runs without one
  if (host !== "cloudflare") await restart();
  let state: { status: string; output?: unknown } = { status: "queued" };
  for (const end = Date.now() + 60_000; Date.now() < end; ) {
    state = (await run(GreetingJob, { job })) as typeof state;
    if (state.status === "complete" || state.status === "errored") break;
    await new Promise((r) => setTimeout(r, 250));
  }
  assert.deepEqual(state, { status: "complete", output: { message: "Hi, Lin!", count: 4 } });
  // the greeting step ran once, after the restart
  assert.deepEqual(await run(CountGreetings), { count: 4, last: "Lin" });
  log(
    host === "cloudflare"
      ? "   the job greeted Lin once (4 greetings; no restart under wrangler dev)"
      : "   the job greeted Lin once after the restart (4 greetings)",
  );
}
