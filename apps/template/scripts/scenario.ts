// The template's part of the cross-host scenario (statewalker-platform#338): what every host must do
// for its application, as an application copied from this one starts its own. Greet answers with
// the greeting setting and counts; the count survives a sleep (on the hosts in a process of their
// own, a restart); the Hello view greets the name typed in it on a subscriber connection; a
// greeting later is a job, the fragment's Workflow, which a restart while it waits does not stop
// and which greets once (statewalker/statewalker-root#879); system.jobs lists that job as alice's,
// with its log and progress, a reader catching up from a stamp; a job that waits is cancelled at
// once; a job that ends tells its starter, on her own pages (statewalker/statewalker-root#880).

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
import {
  CancelJob,
  GetJob,
  type JobDetail,
  type JobInfo,
  jobsView,
  ListJobs,
  OpenJob,
  ShowJobs,
} from "@statewalker/system.jobs/api";
import { dialogsView, SetSetting, ShowWorkbench } from "@statewalker/system.workbench/api";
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
  // a declared error the server part answered as data (`failed`), across the host's RPC
  await assert.rejects(run(GreetingJob, { job: "nobody" }), /No greeting job "nobody"/);
  log(
    host === "cloudflare"
      ? "   the job greeted Lin once (4 greetings; no restart under wrangler dev)"
      : "   the job greeted Lin once after the restart (4 greetings)",
  );

  log("\n5. The job is alice's in system.jobs: its log and progress, caught up from a stamp");
  const { jobs } = (await run(ListJobs)) as { jobs: JobInfo[] };
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.id, job);
  assert.equal(jobs[0]?.title, "Greet Lin");
  assert.equal(jobs[0]?.starter, "alice");
  assert.equal(jobs[0]?.status, "complete");
  const detail = (await run(GetJob, { job })) as JobDetail;
  assert.deepEqual(
    detail.log.map((l) => l.text),
    ["Greeting Lin"],
  );
  assert.deepEqual(detail.progress, { done: 1, total: 1 });
  assert.deepEqual(detail.output, { message: "Hi, Lin!", count: 4 });
  assert.deepEqual(((await run(GetJob, { job, since: detail.stamp })) as JobDetail).log, []);
  log("   Greet Lin: complete, 1 of 1, its log line read once");

  log("\n6. A job that waits is cancelled at once, and greets nobody");
  const waiting = ((await run(GreetLater, { name: "Max", seconds: 600 })) as { job: string }).job;
  for (const end = Date.now() + 30_000; Date.now() < end; ) {
    if (((await run(GetJob, { job: waiting })) as JobDetail).status === "waiting") break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(((await run(CancelJob, { job: waiting })) as JobInfo).status, "cancelled");
  assert.equal(((await run(GetJob, { job: waiting })) as JobDetail).status, "cancelled");
  assert.deepEqual(await run(CountGreetings), { count: 4, last: "Lin" });
  log("   Greet Max: cancelled while it waited");

  log("\n7. The Jobs views on alice's page; a job that ends tells her");
  // a page connected again (the restart of step 4 closed the first)
  tab.reconnect(await connect(RT));
  await run(ShowWorkbench);
  const list = ((await run(ShowJobs)) as { surfaceId: string }).surfaceId;
  assert.equal(list, jobsView("alice"));
  await tab.until(() => tab.model(list)?.jobs?.length === 2);
  const quick = ((await run(GreetLater, { name: "Ann", seconds: 1 })) as { job: string }).job;
  const notes = () =>
    (tab.model(dialogsView("alice"))?.notifications ?? []) as { message: string }[];
  await tab.until(() => notes().some((n) => n.message.includes("Greet Ann")), 60_000);
  const view = ((await run(OpenJob, { job: quick })) as { surfaceId: string }).surfaceId;
  await tab.until(() => tab.model(view)?.job?.status === "complete");
  log("   her Jobs list, the job's view, and “Job “Greet Ann” is done”");
}
