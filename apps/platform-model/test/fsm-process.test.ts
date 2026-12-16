// The FSM process engine as a fragment (statewalker-root#783, ADR fsm-process-engine-as-fragment):
// the explorer's surfaces as workbench views opened per principal, the engine's acts granted by
// the caller's level on the app runtime, over the fragment's stand-in engine.

import { Subscriber } from "@statewalker/core.app-runtime";
import { localHost } from "@statewalker/core.host.node";
import { expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";
import {
  CancelRun,
  ListProcesses,
  ListRuns,
  OpenRun,
  ShowProcesses,
  ShowRuns,
  StartRun,
} from "../fragments/org.statewalker.fsm-process/api.ts";
import { type Act, levelPolicy } from "../fragments/org.statewalker.fsm-process/engine.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;
const FSM = "org.statewalker.fsm-process";

test("levels map onto the engine's acts: read reads, write starts and cancels its own, admin all", async () => {
  const policy = levelPolicy({ alice: "admin", bob: "write", carol: "read" });
  const person = (id: string) => ({ kind: "person" as const, id });
  const owned = { run: "r1", owner: "bob" };
  const can = (who: string, act: Act, target: { process?: string; run?: string; owner?: string }) =>
    policy.can(person(who), act, target);
  expect(can("carol", "run.read", owned)).toBe(true);
  expect(can("carol", "process.start", { process: "review" })).toBe(false);
  expect(can("carol", "run.cancel", owned)).toBe(false);
  expect(can("bob", "process.start", { process: "review" })).toBe(true);
  expect(can("bob", "run.answer", owned)).toBe(true);
  expect(can("bob", "run.cancel", owned)).toBe(true);
  expect(can("bob", "run.cancel", { run: "r2", owner: "alice" })).toBe(false);
  expect(can("bob", "run.terminate", owned)).toBe(false);
  expect(can("bob", "process.publish", {})).toBe(false);
  for (const act of ["process.publish", "run.debug", "run.terminate", "run.cancel"] as Act[])
    expect(can("alice", act, { run: "r1", owner: "bob" }), act).toBe(true);
  expect(can("dave", "run.read", owned)).toBe(false);
});

/** A host with `owner`'s runtime `RT` of the notes application plus the fragment, and calls of
 * the edge's API under a token. */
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
    application: "org.statewalker.app.notes",
    overlay: { add: [FSM] },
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
  expect(tab.model(library).processes.map((p: Json) => p.name)).toEqual(["greet", "review"]);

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
  expect(shown.instances[0]).toMatchObject({ instance: "root", path: ["review", "approve"] });
  expect(shown.requests).toEqual([
    expect.objectContaining({ instance: "root", state: "approve", key: "approved" }),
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
  const mine = (await call(alice, "run", StartRun.id, { process: "review" })).value;

  // a host-internal call with no caller is refused, not run as alice
  await expect(h.api("runtime", RT, "run", StartRun.id, { process: "review" })).rejects.toThrow(
    "No caller",
  );

  // bob holds two tokens under one connection id: his action has no caller and is refused
  const bob1 = await h.login("bob");
  await new Promise((r) => setTimeout(r, 1100)); // a later token differs
  const bob2 = await h.login("bob");
  expect(bob2).not.toBe(bob1);
  const view = (await call(bob1, "run", OpenRun.id, { run: mine.run })).value.surfaceId;
  const first = new Subscriber("x", await h.connectWith(bob1, RT));
  const second = new Subscriber("x", await h.connectWith(bob2, RT));
  await second.until(() => second.model(view)?.run);
  await second.act(view, "cancel", { run: mine.run });
  await second.until(() => second.model(view).status);
  expect(second.model(view).status).toContain("No caller");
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
    application: "org.statewalker.app.notes",
    overlay: { add: [FSM] },
  });
  expect(created.status).toBe(200);
  expect((await call(alice, "share", "bob", "write")).status).toBe(200);
  expect((await call(alice, "share", "carol", "read")).status).toBe(200);

  const mine = await call(alice, "run", StartRun.id, { process: "review" });
  expect(mine.value).toMatchObject({ owner: { id: "alice" }, status: "running" });
  const bobs = await call(bob, "run", StartRun.id, { process: "review" });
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
  expect((await call(carol, "run", StartRun.id, { process: "review" })).status).toBe(403);
  // and her own library view is hers, not alice's
  expect((await call(carol, "run", ShowProcesses.id, {})).value).toEqual({
    surfaceId: "fsm-processes-carol",
  });
}, 60_000);
