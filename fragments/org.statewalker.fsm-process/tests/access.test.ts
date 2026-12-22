// Who may do what in the FSM process fragment (statewalker/statewalker-root#787, ADR
// fsm-process-engine-as-fragment points 4 and 5), on its own test application: the caller's level
// and the member a view is for come from the app runtime's access list as it stands (a level
// changed since a view opened, a team's grant), each level gets the acts of point 5, the runtime's
// path rules narrow by the processes and runs they name (`fsm-process://<process>[/<run>]`), and
// one member's views never reach another member's connection. Driven through the commands, as
// people, agents and the JSON API call them, signed in through the edge.

import { asAgent, issueToken } from "@statewalker/core.app-runtime/access";
import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import {
  AnswerRequest,
  CancelRun,
  DeclineRequest,
  ListProcesses,
  ListRuns,
  OpenDebugger,
  OpenRun,
  ShowProcesses,
  ShowRuns,
  StartRun,
  TerminateRun,
} from "../src/api.js";

// its runtime half and its server part, paired from its package's entries (`.`, `./server`)
const fsmProcess = await fragmentPackage(new URL("..", import.meta.url));

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

async function processesRuntime() {
  const app = await testApplication([l10n, workbench, fsmProcess], { owner: "alice" });
  const { host, runtime } = app;
  const secret = (host.env as unknown as { AUTH_SECRET_KEY: string }).AUTH_SECRET_KEY;
  /** A token naming `teams` (the identity layer's), as the issuer gives one. */
  const tokenOf = (user: string, teams: string[] = []) => issueToken(secret, user, { teams });
  /** A command as `token`'s holder. */
  const runWith = async (token: string, command: { id: string }, args: object = {}) => {
    const res = await host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: runtime, args: [command.id, args] }),
      }),
    );
    const body = (await res.json()) as {
      value?: Json;
      error?: { code: string; message: string; data?: unknown };
    };
    if (res.status !== 200 || body.error)
      throw new Error(body.error?.message ?? `HTTP ${res.status}`);
    return body.value;
  };
  return {
    app,
    tokenOf,
    runWith,
    run: app.run as (command: { id: string }, args?: object) => Promise<Json>,
    runAs: app.runAs as (user: string, command: { id: string }, args?: object) => Promise<Json>,
    /** A subscriber of `user`'s (or of a token's holder). */
    tab: async (user: string, token?: string) =>
      new Subscriber(
        user,
        token ? await host.connectWith(token, runtime) : await app.connect(user),
      ),
  };
}

test("a member's views read with their level now, not the one they had when opened (#336)", async () => {
  const { app, run, runAs, tab } = await processesRuntime();
  await app.call("share", "bob", "admin");
  const bobs = await runAs("bob", StartRun, { process: "review", params: { title: "Q4" } });
  const bob = await tab("bob");
  const { surfaceId: runView } = await runAs("bob", OpenRun, { run: bobs.run });
  await bob.until(() => bob.model(runView)?.can);
  expect(bob.model(runView).can).toEqual({
    answer: true,
    cancel: true,
    terminate: true,
    debug: true,
  });
  const { surfaceId: toolbar } = await runAs("bob", OpenDebugger, { run: bobs.run });
  await bob.until(() => bob.model(toolbar)?.control);
  expect(bob.model(toolbar).status).toBe("");

  // demoted to a writer: every reload after (here, after alice's act on his run: a debugger
  // reloads for its own run's acts only, #554) reads with "write"
  await app.call("share", "bob", "write");
  await run(AnswerRequest, { run: bobs.run, key: "approved", value: true });
  await bob.until(() => bob.model(runView).can.terminate === false);
  expect(bob.model(runView).can).toEqual({
    answer: true,
    cancel: true,
    terminate: false,
    debug: false,
  });
  // the debugger's panels show the refusal, not what they read as an owner
  await bob.until(() => /may not debug/.test(bob.model(toolbar).status));
  expect(bob.model(toolbar).control ?? null).toBeNull();
  // and his acts are a writer's
  await expect(runAs("bob", TerminateRun, { run: bobs.run })).rejects.toThrow(/may not/);
}, 60_000);

test("a team's grant gives its members the team's level, in their calls and their views", async () => {
  const { app, tokenOf, runWith, tab } = await processesRuntime();
  await app.call("share", "acme", "write");
  const carol = tokenOf("carol", ["acme"]);
  const started = await runWith(carol, StartRun, { process: "review", params: { title: "A" } });
  expect(started).toMatchObject({ owner: { id: "carol" }, status: "running" });
  await expect(runWith(carol, TerminateRun, { run: started.run })).rejects.toThrow(/may not/);
  const view = await tab("carol", carol);
  const { surfaceId: runs } = await runWith(carol, ShowRuns);
  expect(runs).toBe("fsm-runs-carol");
  await view.until(() => view.model(runs)?.runs?.length === 1);
  const { surfaceId: runView } = await runWith(carol, OpenRun, { run: started.run });
  await view.until(() => view.model(runView)?.can);
  expect(view.model(runView).can).toMatchObject({ cancel: true, terminate: false });
  // the team made owner: carol's views and acts follow
  await app.call("share", "acme", "admin");
  await app.run(StartRun, { process: "greet", params: { name: "Ada" } });
  await view.until(() => view.model(runView).can.terminate === true);
  expect(await runWith(carol, TerminateRun, { run: started.run })).toMatchObject({
    status: "terminated",
  });
}, 60_000);

test("a team member's views still read as the team's after the runtime wakes", async () => {
  const { app, tokenOf, runWith, tab } = await processesRuntime();
  await app.call("share", "acme", "write");
  const carol = tokenOf("carol", ["acme"]);
  await runWith(carol, StartRun, { process: "review", params: { title: "A" } });
  await runWith(carol, ShowRuns);
  app.sleep();
  // someone else wakes it first: carol's views are reopened before she calls again
  await app.run(ListRuns);
  const alice = await tab("alice");
  await alice.until(() => true);
  await new Promise((resolve) => setTimeout(resolve, 200));
  const view = await tab("carol", carol);
  await view.until(() => view.model("fsm-runs-carol")?.runs?.length === 1);
  expect(view.model("fsm-runs-carol").status).toBe("");
}, 60_000);

test("each level gets the acts of the ADR's point 5", async () => {
  const { app, run, runAs } = await processesRuntime();
  await app.call("share", "wanda", "write");
  await app.call("share", "rita", "read");
  const alices = await run(StartRun, { process: "review", params: { title: "A" } });
  const wandas = await runAs("wanda", StartRun, { process: "review", params: { title: "W" } });

  // read: reads the library and every run; starts, answers, declines, cancels, terminates nothing
  expect(((await runAs("rita", ListRuns)) as Json[]).map((r) => r.run).sort()).toEqual(
    [alices.run, wandas.run].sort(),
  );
  await expect(
    runAs("rita", StartRun, { process: "greet", params: { name: "x" } }),
  ).rejects.toThrow(/may not/);
  for (const [command, args] of [
    [AnswerRequest, { run: alices.run, key: "approved", value: true }],
    [DeclineRequest, { run: alices.run, key: "approved", reason: "no" }],
    [CancelRun, { run: alices.run }],
    [TerminateRun, { run: alices.run }],
  ] as const)
    await expect(runAs("rita", command, args), command.id).rejects.toThrow(/may not|refused/i);

  // write: starts, answers the requests addressed to it (its own runs'), cancels its own run
  // only, terminates none; another member's request it neither sees nor answers (#788)
  const listed = ((await runAs("wanda", ListRuns)) as Json[]).find((r) => r.run === alices.run);
  expect(listed.requests).toEqual([]);
  await expect(
    runAs("wanda", AnswerRequest, { run: alices.run, key: "approved", value: true }),
  ).rejects.toThrow(/No request/);
  await expect(
    runAs("wanda", DeclineRequest, { run: alices.run, key: "approved", reason: "no" }),
  ).rejects.toThrow(/No request/);
  // an admin sees every member's requests and answers them
  const wandasListed = ((await run(ListRuns)) as Json[]).find((r) => r.run === wandas.run);
  expect(wandasListed.requests.map((q: Json) => q.key)).toEqual(["approved"]);
  expect(await run(AnswerRequest, { run: alices.run, key: "approved", value: true })).toMatchObject(
    { status: "completed" },
  );
  const another = await run(StartRun, { process: "review", params: { title: "B" } });
  await expect(runAs("wanda", CancelRun, { run: another.run })).rejects.toThrow(/may not/);
  await expect(runAs("wanda", TerminateRun, { run: wandas.run })).rejects.toThrow(/may not/);
  expect(await runAs("wanda", CancelRun, { run: wandas.run })).toMatchObject({
    status: "cancelled",
  });

  // admin: every act, on anyone's run
  expect(await run(TerminateRun, { run: another.run })).toMatchObject({ status: "terminated" });
  const third = await runAs("wanda", StartRun, { process: "review", params: { title: "C" } });
  expect(await run(CancelRun, { run: third.run })).toMatchObject({ status: "cancelled" });
}, 60_000);

test("an agent answers a request no more than its user: its user's own, not another's (#788)", async () => {
  const { app, tokenOf, runWith, runAs } = await processesRuntime();
  await app.call("share", "wanda", "write");
  await app.call("share", "bob", "write");
  const wandas = await runAs("wanda", StartRun, { process: "review", params: { title: "W" } });
  const bobs = await runAs("bob", StartRun, { process: "review", params: { title: "B" } });
  const assistant = asAgent(tokenOf("wanda"), "assistant");
  await expect(
    runWith(assistant, AnswerRequest, { run: bobs.run, key: "approved", value: true }),
  ).rejects.toThrow(/No request/);
  expect(
    await runWith(assistant, AnswerRequest, { run: wandas.run, key: "approved", value: true }),
  ).toMatchObject({ status: "completed" });
}, 60_000);

test("path rules naming a process or a run narrow what members see and do there", async () => {
  const { app, run, runAs, tab } = await processesRuntime();
  await app.call("share", "bob", "write");
  const hidden = await run(StartRun, { process: "review", params: { title: "secret" } });
  // bob's own run: its request is addressed to him (#788), so a rule alone keeps him from it
  const open = await runAs("bob", StartRun, { process: "review", params: { title: "open" } });
  await app.call("setRules", [
    // bob only reads the review process (and its runs) ...
    { path: "fsm-process://review", mode: "read", user: "bob" },
    // ... and never sees this one run
    { path: `fsm-process://review/${hidden.run}`, mode: "hidden", user: "bob" },
  ]);
  const listed = ((await runAs("bob", ListRuns)) as Json[]).map((r) => r.run);
  expect(listed).toEqual([open.run]);
  // the library: review is not his to start; greet is
  const startable = ((await runAs("bob", ListProcesses)) as Json[]).map((p) => p.name);
  expect(startable).not.toContain("review");
  expect(startable).toContain("greet");
  await expect(
    runAs("bob", StartRun, { process: "review", params: { title: "x" } }),
  ).rejects.toThrow(/may not/);
  expect(await runAs("bob", StartRun, { process: "greet", params: { name: "x" } })).toMatchObject({
    status: "completed",
  });
  // read-only there: no answer, not even to his own run's request; the hidden run is missing
  await expect(
    runAs("bob", AnswerRequest, { run: open.run, key: "approved", value: true }),
  ).rejects.toThrow(/may not/);
  await expect(runAs("bob", OpenRun, { run: hidden.run })).rejects.toThrow(/No run/);
  // as a declared code, with the engine's reason
  await expect(runAs("bob", OpenRun, { run: hidden.run })).rejects.toMatchObject({
    code: "not-found",
    data: { reason: expect.stringMatching(/No run/) },
  });
  await expect(
    runAs("bob", AnswerRequest, { run: hidden.run, key: "approved", value: true }),
  ).rejects.toThrow(/No run/);
  // his views follow the rules too
  const bob = await tab("bob");
  const { surfaceId: runs } = await runAs("bob", ShowRuns);
  await bob.until(() => bob.model(runs)?.runs?.length);
  expect(
    bob
      .model(runs)
      .runs.map((r: Json) => r.run)
      .sort(),
  ).not.toContain(hidden.run);
  const { surfaceId: library } = await runAs("bob", ShowProcesses);
  await bob.until(() => bob.model(library)?.processes?.length);
  expect(bob.model(library).processes.map((p: Json) => p.name)).not.toContain("review");
  const { surfaceId: runView } = await runAs("bob", OpenRun, { run: open.run });
  await bob.until(() => bob.model(runView)?.can);
  expect(bob.model(runView).can).toMatchObject({ answer: false, cancel: false });
  // alice, whom no rule names, still sees and does everything
  expect(((await run(ListRuns)) as Json[]).length).toBe(3);
}, 60_000);

test("one member's views never reach another member's connection", async () => {
  const { app, runAs, tab } = await processesRuntime();
  await app.call("share", "bob", "write");
  const alice = await tab("alice");
  const bob = await tab("bob");
  const bobs = await runAs("bob", StartRun, { process: "review", params: { title: "B" } });
  const { surfaceId: runs } = await runAs("bob", ShowRuns);
  const { surfaceId: runView } = await runAs("bob", OpenRun, { run: bobs.run });
  const { surfaceId: library } = await runAs("alice", ShowProcesses);
  await bob.until(() => bob.model(runView)?.run);
  await alice.until(() => alice.model(library)?.processes?.length);
  // bob's run asks him: its request's view is his (#788)
  const asked = `fsm-request-bob-${bobs.run}-root-approved`;
  await bob.until(() => bob.model(asked)?.request);
  // alice's connection got her library, none of bob's views; bob's none of hers
  const bobsViews = bob.surfaces().filter((s) => s.startsWith("fsm-"));
  const alicesViews = alice.surfaces().filter((s) => s.startsWith("fsm-"));
  expect(bobsViews.sort()).toEqual([runView, runs, asked].sort());
  expect(alicesViews).toEqual([library]);
  expect(alice.model(runs)).toBeUndefined();
  expect(alice.model(runView)).toBeUndefined();
  expect(alice.model(asked)).toBeUndefined();
}, 60_000);
