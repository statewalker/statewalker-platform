// The prototype's cross-host scenario (statewalker/statewalker-root#961): the rewritten hello and
// notes on a host, every call through its edge. PORTED from apps/template/scripts/scenario.ts
// (hello, steps 1 to 6) and the core of apps/notes' (notes), with the declared errors and the
// typed changes added; notes-export, a fragment in today's API, reaches the rewritten notes.

import assert from "node:assert/strict";
import { Subscriber } from "@statewalker/core.app-runtime/testing";
import type { HostRun } from "@statewalker/devkit.app-shell.node/hosts";
import {
  CancelJob,
  GetJob,
  type JobDetail,
  type JobInfo,
  ListJobs,
} from "@statewalker/system.jobs/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { declarationApp } from "../application.ts";
import {
  CountGreetings,
  Greet,
  GreetingJob,
  GreetLater,
  ShowHello,
} from "../fragments/org.statewalker.hello/src/api.ts";
import {
  AddNote,
  ListNotes,
  RemoveNote,
  ShowNotes,
} from "../fragments/org.statewalker.notes/src/api.ts";

const RT = "alice/declaration";
// biome-ignore lint/suspicious/noExplicitAny: answers are JSON
type Json = any;

export async function scenario(
  {
    api,
    connect,
    restart,
    host,
  }: Pick<HostRun, "api" | "connect" | "restart"> & Partial<Pick<HostRun, "host">>,
  log: (line: string) => void = console.log,
) {
  const run = (command: { id: string }, args: object = {}) =>
    api("runtime", RT, "run", command.id, args) as Promise<Json>;

  log(`\n1. hello: greet answers with the greeting setting and counts (${host ?? "?"})`);
  await api("runtime", RT, "create", { id: RT, owner: "alice", application: declarationApp.id });
  assert.deepEqual(await run(Greet, { name: "Ada" }), { message: "Hello, Ada!", count: 1 });
  await run(SetSetting, { key: "org.statewalker.hello/greeting", value: "Hi" });
  assert.deepEqual(await run(Greet, { name: "Bob" }), { message: "Hi, Bob!", count: 2 });
  // the input schema's limits, checked by @cfworker/json-schema in the runtime
  await assert.rejects(run(Greet, { name: "  " }), /1 to 100/);
  await assert.rejects(run(Greet, { name: "x".repeat(101) }), /1 to 100/);
  await assert.rejects(run(GreetLater, { name: "Lin", seconds: 0 }), /1 to 3600/);
  log("   greeted Ada and Bob; a blank name, a long one and a wait of 0 refused by the schema");

  log("\n2. Sleep: the count is kept in the server part");
  await restart();
  assert.deepEqual(await run(CountGreetings), { count: 2, last: "Bob" });
  log("   2 greetings, the last Bob");

  log("\n3. The Hello view reloads on GreetingsChanged, from the view and from a command");
  const tab = new Subscriber("tab", await connect(RT));
  const { surfaceId } = await run(ShowHello);
  await tab.until(() => tab.model(surfaceId)?.labels);
  // its tab's title is the view type's (point 5), set by the shim
  assert.equal(tab.model(surfaceId).title, "Hello");
  await tab.write(surfaceId, "/name", "Grace");
  assert.deepEqual(await tab.act(surfaceId, "greet"), { ok: true });
  await tab.until(() => tab.model(surfaceId).message === "Hi, Grace!");
  await tab.until(() => tab.model(surfaceId).count === "Greetings so far: 3");
  await run(Greet, { name: "Dan" });
  await tab.until(() => tab.model(surfaceId).count === "Greetings so far: 4");
  log("   Grace from the view, Dan from a command: 4 greetings shown");

  log("\n4. A greeting later: the server part's Workflow, through a restart; its view follows");
  const { job } = (await run(GreetLater, { name: "Lin", seconds: 3 })) as { job: string };
  await restart();
  let state: { status: string; output?: unknown } = { status: "queued" };
  for (const end = Date.now() + 60_000; Date.now() < end; ) {
    state = (await run(GreetingJob, { job })) as typeof state;
    if (state.status === "complete" || state.status === "errored") break;
    await new Promise((r) => setTimeout(r, 250));
  }
  assert.deepEqual(state, { status: "complete", output: { message: "Hi, Lin!", count: 5 } });
  assert.deepEqual(await run(CountGreetings), { count: 5, last: "Lin" });
  // a declared error: `not-found`, its message from its schema's description
  await assert.rejects(run(GreetingJob, { job: "nobody" }), /No greeting job "nobody"/);
  log("   the job greeted Lin once after the restart (5 greetings); an unknown job: not-found");

  log(
    "\n5. The job is alice's (the adapter acted as the caller, point 3); one that waits is cancelled",
  );
  const { jobs } = (await run(ListJobs)) as { jobs: JobInfo[] };
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.title, "Greet Lin");
  assert.equal(jobs[0]?.starter, "alice");
  const detail = (await run(GetJob, { job })) as JobDetail;
  assert.deepEqual(
    detail.log.map((l) => l.text),
    ["Greeting Lin"],
  );
  const waiting = ((await run(GreetLater, { name: "Max", seconds: 600 })) as { job: string }).job;
  for (const end = Date.now() + 30_000; Date.now() < end; ) {
    if (((await run(GetJob, { job: waiting })) as JobDetail).status === "waiting") break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(((await run(CancelJob, { job: waiting })) as JobInfo).status, "cancelled");
  log("   Greet Lin: alice's, its log line; Greet Max: cancelled while it waited");

  log("\n6. notes: added, listed, removed; declared errors; kept across a restart");
  const bread = (await run(AddNote, { text: "buy bread" })) as { id: string };
  await run(AddNote, { text: "call Ada" });
  await assert.rejects(run(AddNote, { text: " " }), /The note's text \(not empty\)/);
  assert.deepEqual(
    ((await run(ListNotes)) as { notes: { text: string }[] }).notes.map((n) => n.text),
    ["buy bread", "call Ada"],
  );
  await restart();
  assert.deepEqual(await run(RemoveNote, { id: bread.id }), { id: bread.id });
  await assert.rejects(run(RemoveNote, { id: bread.id }), new RegExp(`No note "${bread.id}"`));
  log("   2 notes, one removed after the restart; a blank one and a second remove refused");

  log("\n7. The Notes view reloads on NotesChanged; notes-export (today's API) acts from it");
  tab.reconnect(await connect(RT));
  const notesView = ((await run(ShowNotes)) as { surfaceId: string }).surfaceId;
  await tab.until(() => tab.model(notesView)?.notes?.length === 1);
  assert.equal(tab.model(notesView).title, "Notes");
  await run(AddNote, { text: "from a command" });
  await tab.until(() => tab.model(notesView).notes.length === 2);
  assert.deepEqual(await tab.act(notesView, "add", { text: "from the view" }), { ok: true });
  await tab.until(() => tab.model(notesView).notes.length === 3);
  const actions = tab.model(notesView).actions as { key: string; title: string }[];
  assert.deepEqual(
    actions.map((a) => a.key),
    ["org.statewalker.notes-export#0"],
  );
  assert.deepEqual(await tab.act(notesView, "action", { key: actions[0]?.key }), { ok: true });
  await tab.until(() => /3/.test(String(tab.model(notesView).status)));
  log(`   3 notes shown; notes-export's button: “${tab.model(notesView).status}”`);
}
