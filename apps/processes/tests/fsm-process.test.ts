// The FSM process engine as a fragment (statewalker-root#783, ADR fsm-process-engine-as-fragment):
// the explorer's surfaces as workbench views opened per principal, the engine's acts granted by
// the caller's level on the app runtime, on statewalker-fsm's engine in the fragment's instance
// (statewalker-root#785).

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { localHost } from "@statewalker/core.host.node";
import {
  AnswerRequest,
  CancelRun,
  DeclineRequest,
  ListProcesses,
  ListRuns,
  OpenRun,
  ShowProcesses,
  ShowRuns,
  StartRun,
  TerminateRun,
} from "@statewalker/fragment.fsm-process/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { processesApp } from "../application.ts";
import { catalog } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

/** A host with `owner`'s runtime `RT` of the processes application (the workbench and the
 * fragment), and calls of the edge's API under a token. Moved from apps/platform-model, where the
 * runtime was the notes application with the fragment added (statewalker-platform#338); adding a
 * fragment to a running application is the notes application's scenario's. */
async function setup(RT: string, owner: string) {
  const h = localHost(catalog, { debug: true });
  const call = async (token: string, method: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    return { status: res.status, ...((await res.json()) as Json) };
  };
  const token = await h.login(owner);
  const created = await call(token, "create", {
    id: RT,
    owner,
    application: processesApp.id,
  });
  expect(created.status).toBe(200);
  return { h, call, token };
}

test("the explorer as workbench views: library, start form, run, runs; cancel from the run view", async () => {
  const RT = "test/processes";
  const { h, call, token } = await setup(RT, "test");
  const run = async (command: { id: string }, args: object = {}) => {
    const answer = await call(token, "run", command.id, args);
    expect(answer.status, JSON.stringify(answer)).toBe(200);
    return answer.value as Json;
  };
  const tab = new Subscriber("tab", await h.connectWith(token, RT));

  // the library, a view of the owner's (one per principal)
  const { surfaceId: library } = await run(ShowProcesses);
  expect(library).toBe("fsm-processes-test");
  await tab.until(() => tab.model(library)?.processes);
  expect(tab.model(library).processes.map((p: Json) => p.name)).toEqual([
    "Batch",
    "Crowd",
    "Expense",
    "Hello",
    "Item",
    "Notes",
    "Pair",
    "Steps",
    "Trio",
    "doze",
    "greet",
    "nap",
    "remind",
    "review",
  ]);

  // choose opens the Start form, start starts a run and opens its view
  expect(await tab.act(library, "choose", { process: "review" })).toEqual({ ok: true });
  const start = "fsm-start-test-review";
  await tab.until(() => tab.model(start)?.process);
  expect(tab.model(start).process).toMatchObject({ name: "review", version: 1 });
  expect(await tab.write(start, "/draft/title", "Q4 report")).toEqual({ ok: true });
  expect(await tab.act(start, "start")).toEqual({ ok: true });
  await tab.until(() => runSurface(tab));
  const runView = runSurface(tab) as string;
  await tab.until(() => tab.model(runView)?.run?.status === "running");
  const shown = tab.model(runView);
  expect(shown.run).toMatchObject({ process: "review", owner: { id: "test" }, live: true });
  expect(shown.instances[0]).toMatchObject({ instance: "root", path: ["review", "Approve"] });
  expect(shown.requests).toEqual([
    expect.objectContaining({ instance: "root", state: "Approve", key: "approved" }),
  ]);

  // the runs view lists it, newest first, with its open request
  const { surfaceId: runs } = await run(ShowRuns);
  expect(runs).toBe("fsm-runs-test");
  await tab.until(() => tab.model(runs)?.runs?.length === 1);
  expect(tab.model(runs).runs[0]).toMatchObject({ process: "review", status: "running" });
  expect(tab.model(runs).runs[0].requests).toHaveLength(1);

  // a second run, by command (agents and the JSON API)
  const greeted = await run(StartRun, { process: "greet", params: { name: "Ada" } });
  expect(greeted).toMatchObject({ process: "greet", status: "completed" });
  await tab.until(() => tab.model(runs).runs.length === 2);
  expect(tab.model(runs).runs.map((r: Json) => r.process)).toEqual(["greet", "review"]);

  // cancel from the run view: the run view and the runs view follow
  const id = shown.run.run;
  expect(await tab.act(runView, "cancel", { run: id })).toEqual({ ok: true });
  await tab.until(() => tab.model(runView).run.status === "cancelled");
  await tab.until(
    () => tab.model(runs).runs.find((r: Json) => r.run === id).status === "cancelled",
  );
  expect(tab.model(runView).requests).toEqual([]);

  // its data survives a sleep
  h.sleep();
  expect((await run(ListRuns)).map((r: Json) => r.status).sort()).toEqual([
    "cancelled",
    "completed",
  ]);
  h.sleep();
}, 60_000);

test("no caller is never the owner: a command without a token, an action under two tokens", async () => {
  const RT = "alice/processes";
  const { h, call, token: alice } = await setup(RT, "alice");
  expect((await call(alice, "share", "bob", "write")).status).toBe(200);
  const mine = (
    await call(alice, "run", StartRun.id, { process: "review", params: { title: "Q4" } })
  ).value;

  // a host-internal call with no caller is refused, not run as alice
  await expect(h.api("runtime", RT, "run", StartRun.id, { process: "review" })).rejects.toThrow(
    "No caller",
  );

  // bob holds two tokens under one connection id: his action is refused before it runs (#325)
  const bob1 = await h.login("bob");
  await new Promise((r) => setTimeout(r, 1100)); // a later token differs
  const bob2 = await h.login("bob");
  expect(bob2).not.toBe(bob1);
  const view = (await call(bob1, "run", OpenRun.id, { run: mine.run })).value.surfaceId;
  const first = new Subscriber("x", await h.connectWith(bob1, RT));
  const second = new Subscriber("x", await h.connectWith(bob2, RT));
  await second.until(() => second.model(view)?.run);
  expect(await second.act(view, "cancel", { run: mine.run })).toMatchObject({
    ok: false,
    error: expect.stringContaining("ambiguous"),
  });
  expect(second.model(view).run.status).toBe("running");
  // with one token again, the policy answers for bob: not his run
  first.stub.close();
  const alone = new Subscriber("y", await h.connectWith(bob1, RT));
  await alone.until(() => alone.model(view)?.run);
  await alone.act(view, "cancel", { run: mine.run });
  await alone.until(() => alone.model(view).status?.includes("run.cancel"));
  expect(alone.model(view).run.status).toBe("running");
}, 60_000);

const runSurface = (tab: Subscriber) =>
  tab.stub.surfaceIds().find((id: string) => id.startsWith("fsm-run-test-"));

test("members by level: a reader sees, a writer starts and cancels only its own runs", async () => {
  const h = localHost(catalog, { debug: true });
  const RT = "alice/processes";
  const call = async (token: string, method: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    return { status: res.status, ...((await res.json()) as Json) };
  };
  const [alice, bob, carol] = await Promise.all(["alice", "bob", "carol"].map((u) => h.login(u)));
  const created = await call(alice, "create", {
    id: RT,
    owner: "alice",
    application: processesApp.id,
  });
  expect(created.status).toBe(200);
  expect((await call(alice, "share", "bob", "write")).status).toBe(200);
  expect((await call(alice, "share", "carol", "read")).status).toBe(200);

  const mine = await call(alice, "run", StartRun.id, {
    process: "review",
    params: { title: "Q4" },
  });
  expect(mine.value).toMatchObject({ owner: { id: "alice" }, status: "running" });
  const bobs = await call(bob, "run", StartRun.id, { process: "review", params: { title: "Q4" } });
  expect(bobs.value).toMatchObject({ owner: { id: "bob" }, status: "running" });

  // bob may not cancel alice's run, may cancel his own
  const refused = await call(bob, "run", CancelRun.id, { run: mine.value.run });
  expect(refused.status).not.toBe(200);
  expect(JSON.stringify(refused)).toContain("run.cancel");
  expect((await call(bob, "run", CancelRun.id, { run: bobs.value.run })).value).toMatchObject({
    status: "cancelled",
  });

  // carol reads every run, may start nothing
  const listed = await call(carol, "run", ListRuns.id, {});
  expect(listed.value.map((r: Json) => r.owner.id).sort()).toEqual(["alice", "bob"]);
  expect((await call(carol, "run", ListProcesses.id, {})).value).toEqual([]);
  expect(
    (await call(carol, "run", StartRun.id, { process: "review", params: { title: "Q4" } })).status,
  ).toBe(403);
  // and her own library view is hers, not alice's
  expect((await call(carol, "run", ShowProcesses.id, {})).value).toEqual({
    surfaceId: "fsm-processes-carol",
  });
}, 60_000);

test("the run view answers a request, declines one with a reason, and an owner terminates", async () => {
  const RT = "test/requests";
  const { h, call, token } = await setup(RT, "test");
  const run = async (command: { id: string }, args: object = {}) => {
    const answer = await call(token, "run", command.id, args);
    expect(answer.status, JSON.stringify(answer)).toBe(200);
    return answer.value as Json;
  };
  const tab = new Subscriber("tab", await h.connectWith(token, RT));

  // a Start form refuses an empty required parameter, and says which
  const { surfaceId: library } = await run(ShowProcesses);
  await tab.until(() => tab.model(library)?.processes);
  expect(tab.model(library).processes.find((p: Json) => p.name === "review").required).toEqual([
    "title",
  ]);
  await tab.act(library, "choose", { process: "review" });
  const start = "fsm-start-test-review";
  await tab.until(() => tab.model(start)?.process);
  expect(tab.model(start).process.required).toEqual(["title"]);
  await tab.act(start, "start");
  await tab.until(() => String(tab.model(start).status).includes("title"));
  expect(runSurface(tab)).toBeUndefined();

  // answered from its run view
  const a = await run(StartRun, { process: "review", params: { title: "Q4" } });
  const { surfaceId: aView } = await run(OpenRun, { run: a.run });
  await tab.until(() => tab.model(aView)?.requests?.length === 1);
  expect(await tab.act(aView, "answer", { key: "approved", value: true })).toEqual({ ok: true });
  await tab.until(() => tab.model(aView).run.status === "completed");
  expect(tab.model(aView).requests).toEqual([]);

  // declined, with a reason; an empty one is refused in the view's status
  const b = await run(StartRun, { process: "review", params: { title: "Q1" } });
  const { surfaceId: bView } = await run(OpenRun, { run: b.run });
  await tab.until(() => tab.model(bView)?.requests?.length === 1);
  await tab.act(bView, "decline", { key: "approved", reason: "" });
  await tab.until(() => String(tab.model(bView).status).includes("reason"));
  expect(tab.model(bView).run.status).toBe("running");
  await tab.act(bView, "decline", { key: "approved", reason: "Not mine" });
  await tab.until(() => tab.model(bView).run.status === "completed");
  expect(tab.model(bView).status).toBe("");

  // terminated by the owner (admin), from the view and by command
  const c = await run(StartRun, { process: "review", params: { title: "Q2" } });
  const { surfaceId: cView } = await run(OpenRun, { run: c.run });
  await tab.until(() => tab.model(cView)?.run?.live);
  await tab.act(cView, "terminate", { run: c.run });
  await tab.until(() => tab.model(cView).run.status === "terminated");
  const d = await run(StartRun, { process: "review", params: { title: "Q3" } });
  expect(await run(TerminateRun, { run: d.run })).toMatchObject({ status: "terminated" });
  // the agents' and JSON API's answer and decline
  const e = await run(StartRun, { process: "review", params: { title: "Q5" } });
  expect(await run(AnswerRequest, { run: e.run, key: "approved", value: false })).toMatchObject({
    status: "completed",
  });
  const g = await run(StartRun, { process: "review", params: { title: "Q6" } });
  expect(await run(DeclineRequest, { run: g.run, key: "approved", reason: "Later" })).toMatchObject(
    { status: "completed" },
  );
}, 60_000);

test("a writer may not terminate, even its own run", async () => {
  const RT = "alice/terminate";
  const { h, call } = await setup(RT, "alice");
  const alice = await h.login("alice");
  expect((await call(alice, "share", "bob", "write")).status).toBe(200);
  const bob = await h.login("bob");
  const own = (await call(bob, "run", StartRun.id, { process: "review", params: { title: "B" } }))
    .value;
  const refused = await call(bob, "run", TerminateRun.id, { run: own.run });
  expect(refused.status).not.toBe(200);
  const listed = (await call(bob, "run", ListRuns.id, {})).value;
  expect(listed[0]).toMatchObject({ run: own.run, status: "running" });
}, 60_000);

test("each member's run view says what that member may do; the surfaces are the client half's components", async () => {
  const RT = "alice/can";
  const { h, call, token: alice } = await setup(RT, "alice");
  expect((await call(alice, "share", "bob", "write")).status).toBe(200);
  expect((await call(alice, "share", "carol", "read")).status).toBe(200);
  const [bob, carol] = await Promise.all([h.login("bob"), h.login("carol")]);
  const started = (
    await call(bob, "run", StartRun.id, { process: "review", params: { title: "B" } })
  ).value;
  const canOf = async (token: string, user: string) => {
    const tab = new Subscriber(user, await h.connectWith(token, RT));
    const { surfaceId } = (await call(token, "run", OpenRun.id, { run: started.run })).value;
    expect(surfaceId).toBe(`fsm-run-${user}-${started.run}`);
    await tab.until(() => tab.model(surfaceId)?.can);
    return { tab, surfaceId, can: tab.model(surfaceId).can };
  };
  expect((await canOf(alice, "alice")).can).toEqual({
    answer: true,
    cancel: true,
    terminate: true,
    debug: true,
  });
  expect((await canOf(bob, "bob")).can).toEqual({
    answer: true,
    cancel: true,
    terminate: false,
    debug: false,
  });
  const reader = await canOf(carol, "carol");
  expect(reader.can).toEqual({ answer: false, cancel: false, terminate: false, debug: false });
  // the run view is the client half's RunView, its texts in labels
  expect(reader.tab.model(reader.surfaceId).labels).toMatchObject({
    cancel: "Cancel the run",
    terminate: "Terminate the run",
  });
  expect(reader.tab.model(reader.surfaceId).title).toBe(`review ${started.run}`);
}, 60_000);

test("the explorer speaks the interface language: its one multi-locale sidecar (org.statewalker.fsm-process.l10n)", async () => {
  const RT = "test/l10n";
  const { h, call, token } = await setup(RT, "test");
  const run = async (command: { id: string }, args: object = {}) => {
    const answer = await call(token, "run", command.id, args);
    expect(answer.status, JSON.stringify(answer)).toBe(200);
    return answer.value as Json;
  };
  await run(SetSetting, { key: "system.l10n/locale", value: "fr" });
  const tab = new Subscriber("tab", await h.connectWith(token, RT));
  const { surfaceId: library } = await run(ShowProcesses);
  await tab.until(() => tab.model(library)?.labels);
  expect(tab.model(library).title).toBe("Processus");
  expect(tab.model(library).labels.start).toBe("Démarrer");
  await tab.act(library, "choose", { process: "review" });
  await tab.until(() => tab.model("fsm-start-test-review")?.labels);
  expect(tab.model("fsm-start-test-review").labels).toMatchObject({
    start: "Démarrer",
    title: "title (obligatoire)",
  });
  const started = await run(StartRun, { process: "review", params: { title: "Q4" } });
  const { surfaceId: one } = await run(OpenRun, { run: started.run });
  await run(SetSetting, { key: "system.l10n/locale", value: "ru" });
  await tab.until(() => tab.model(one)?.labels?.cancel === "Отменить запуск");
  expect(tab.model(one).labels.terminate).toBe("Прервать запуск");
}, 60_000);
