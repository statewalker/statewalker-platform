// An engine request as a workbench view (statewalker/statewalker-root#788; ADR
// fsm-process-engine-as-fragment, point 6): an open request of a run opens as a view of its own,
// one per member, from the runs and the run surfaces (or `open-request`), is answered or declined
// there, and the run moves on. A run's requests are addressed to its owner: only they, or an
// admin, open and answer one. Driven through the commands and the views' actions, as a page does,
// on the fragment's own test application.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, SetSetting, ShowWorkbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import {
  ListRuns,
  OpenRequestView,
  OpenRun,
  REQUEST_COMPONENT,
  ShowRuns,
  StartRun,
  viewPrefixes,
} from "../src/api.js";

// its runtime half and its server part, paired from its package's entries (`.`, `./server`)
const fsmProcess = await fragmentPackage(new URL("..", import.meta.url));

// biome-ignore lint/suspicious/noExplicitAny: answers and views are any JSON
type Json = any;

async function requestsRuntime() {
  const app = await testApplication([l10n, workbench, fsmProcess], { owner: "alice" });
  await app.call("share", "bob", "write");
  await app.call("share", "carol", "write");
  const runAs = app.runAs as (
    user: string,
    command: { id: string },
    args?: object,
  ) => Promise<Json>;
  const tab = async (user: string) => new Subscriber(user, await app.connect(user));
  const review = async (user: string, title = "Q4 report") =>
    (await runAs(user, StartRun, { process: "review", params: { title } })).run as string;
  const statusOf = async (user: string, run: string) =>
    ((await runAs(user, ListRuns)) as Json[]).find((r) => r.run === run)?.status;
  /** The request view of `run` a tab shows, once it shows one. */
  const viewOf = async (tab: Subscriber, run: string) => {
    let id: string | undefined;
    await tab.until(
      () =>
        (id = tab.surfaces().find((s) => s.startsWith(viewPrefixes.request) && s.includes(run))),
    );
    return id as string;
  };
  /** A member's notifications, as their tab shows them (their own dialogs view). */
  const notes = (tab: Subscriber, user: string) =>
    ((tab.model(dialogsView(user)) as Json)?.notifications ?? []) as Json[];
  await runAs("alice", ShowWorkbench);
  return { app, runAs, tab, review, statusOf, viewOf, notes };
}

test("a request opens as its addressee's view, is answered there, and the run moves on", async () => {
  const { runAs, tab, review, statusOf, notes } = await requestsRuntime();
  const r = await review("bob");
  const bob = await tab("bob");
  const { surfaceId } = await runAs("bob", OpenRequestView, { run: r, key: "approved" });
  expect(surfaceId.startsWith(viewPrefixes.request)).toBe(true);
  await bob.until(() => bob.model(surfaceId)?.request);
  const model = bob.model(surfaceId);
  expect(model.request).toMatchObject({
    key: "approved",
    instance: "root",
    kind: "approval",
    message: "Approve this?",
  });
  expect(model.run).toMatchObject({ run: r, process: "review", status: "running" });
  expect(model.can).toEqual({ answer: true });
  expect(model.title).toContain("review");
  expect(bob.components(surfaceId)).toEqual([{ id: "root", component: REQUEST_COMPONENT }]);

  expect(await bob.act(surfaceId, "answer", { value: true })).toEqual({ ok: true });
  expect(await statusOf("bob", r)).toBe("completed");
  // answered, its view closes
  await bob.until(() => !bob.surfaces().includes(surfaceId));
  // and the page says that the answer went
  await bob.until(() =>
    notes(bob, "bob").some((n) => n.message === "Your answer was sent: Approve this?"),
  );
}, 60_000);

test("a request opens from the runs and from the run surfaces; a decline needs a reason", async () => {
  const { runAs, tab, review, statusOf, viewOf } = await requestsRuntime();
  const first = await review("bob", "first");
  const second = await review("bob", "second");
  const bob = await tab("bob");

  const { surfaceId: runs } = await runAs("bob", ShowRuns);
  await bob.until(() => bob.model(runs)?.runs?.length === 2);
  expect(await bob.act(runs, "request", { run: first, key: "approved", instance: "root" })).toEqual(
    { ok: true },
  );
  const fromRuns = await viewOf(bob, first);
  await bob.until(() => bob.model(fromRuns)?.request?.key === "approved");

  const { surfaceId: runView } = await runAs("bob", OpenRun, { run: second });
  await bob.until(() => bob.model(runView)?.requests?.length === 1);
  expect(await bob.act(runView, "request", { key: "approved", instance: "root" })).toEqual({
    ok: true,
  });
  const fromRun = await viewOf(bob, second);
  await bob.until(() => bob.model(fromRun)?.request);

  // a decline needs a reason: refused in the view's status, the request still open
  expect(await bob.act(fromRun, "decline", { reason: " " })).toEqual({ ok: true });
  await bob.until(() => /reason/.test(bob.model(fromRun)?.status ?? ""));
  expect(await statusOf("bob", second)).toBe("running");
  expect(await bob.act(fromRun, "decline", { reason: "Not mine" })).toEqual({
    ok: true,
  });
  expect(await statusOf("bob", second)).toBe("completed");
  await bob.until(() => !bob.surfaces().includes(fromRun));
}, 60_000);

test("only a request's addressee, or an admin, opens and answers it", async () => {
  const { runAs, tab, review, statusOf } = await requestsRuntime();
  const r = await review("bob");
  // carol writes, but the request is bob's: she has none to open
  await expect(runAs("carol", OpenRequestView, { run: r, key: "approved" })).rejects.toThrow(
    /No request/,
  );
  // alice owns the runtime: she opens it in her own view, and answers it there
  const alice = await tab("alice");
  const { surfaceId } = await runAs("alice", OpenRequestView, { run: r, key: "approved" });
  expect(surfaceId).toContain("alice");
  await alice.until(() => alice.model(surfaceId)?.request);
  expect(alice.model(surfaceId).can).toEqual({ answer: true });
  expect(await alice.act(surfaceId, "answer", { value: false })).toEqual({ ok: true });
  expect(await statusOf("bob", r)).toBe("completed");
}, 60_000);

test("a request opened by a run notifies its addressee, opens as their view, is answered there, and the run moves on", async () => {
  const { runAs, tab, review, statusOf, viewOf, notes } = await requestsRuntime();
  const bob = await tab("bob");
  const carol = await tab("carol");
  const alice = await tab("alice");
  const r = await review("bob");
  // bob is told, with a button that opens the request
  await bob.until(() => notes(bob, "bob").length === 1);
  expect(notes(bob, "bob")[0]).toMatchObject({
    level: "info",
    actions: [{ command: OpenRequestView.id, args: { run: r, key: "approved", instance: "root" } }],
  });
  expect(notes(bob, "bob")[0].message).toContain("Approve this?");
  // its view is open on his page: no one else's
  const view = await viewOf(bob, r);
  expect(view).toContain("bob");
  await bob.until(() => bob.model(view)?.request?.key === "approved");
  expect(notes(carol, "carol")).toEqual([]);
  expect(notes(alice, "alice")).toEqual([]);
  expect(carol.surfaces().some((s) => s.startsWith(viewPrefixes.request))).toBe(false);

  // the notification's button opens it (in front): the same view
  const { surfaceId } = await runAs("bob", OpenRequestView, {
    run: r,
    key: "approved",
    instance: "root",
  });
  expect(surfaceId).toBe(view);
  expect(await bob.act(view, "answer", { value: true })).toEqual({ ok: true });
  expect(await statusOf("bob", r)).toBe("completed");
  await bob.until(() => !bob.surfaces().includes(view));
  // what it told of is over: it is taken back
  await bob.until(() => !notes(bob, "bob").some((n) => n.message.includes("asks:")));
}, 60_000);

test("a request's notification follows its setting: not told, or in the bell's list alone", async () => {
  const { runAs, tab, review, viewOf, notes } = await requestsRuntime();
  const bob = await tab("bob");
  const opened = async (value: string, title: string) => {
    await runAs("alice", SetSetting, { key: "org.statewalker.fsm-process/notify", value });
    await viewOf(bob, await review("bob", title));
    await new Promise((r) => setTimeout(r, 300)); // the notification follows the request
  };
  await opened("off", "Dropped");
  expect(notes(bob, "bob")).toEqual([]);
  await opened("bell", "Listed");
  await bob.until(() => notes(bob, "bob").length > 0);
  expect(notes(bob, "bob")).toHaveLength(1);
  expect(notes(bob, "bob")[0]).toMatchObject({ quiet: true });
}, 60_000);

test("a request a timer opens, while nobody acts on the runtime, notifies and opens too", async () => {
  const { runAs, tab, viewOf, notes, statusOf } = await requestsRuntime();
  const bob = await tab("bob");
  const { run: r } = await runAs("bob", StartRun, { process: "remind" });
  expect(notes(bob, "bob")).toEqual([]);
  // a second later its timer asks: nobody calls the runtime meanwhile
  await bob.until(() => notes(bob, "bob").length === 1, 15_000);
  expect(notes(bob, "bob")[0].message).toContain("Still approve this?");
  const view = await viewOf(bob, r);
  await bob.until(() => bob.model(view)?.request?.key === "approved");
  expect(await bob.act(view, "answer", { value: false })).toEqual({ ok: true });
  expect(await statusOf("bob", r)).toBe("completed");
}, 60_000);

test("a reconnecting page gets its open request views back, across the runtime's sleep", async () => {
  const { app, tab, review, viewOf, statusOf } = await requestsRuntime();
  const r = await review("bob");
  const first = await tab("bob");
  const view = await viewOf(first, r);
  // the page goes away, the runtime sleeps; a new page of bob's finds the view again
  app.sleep();
  const again = await tab("bob");
  expect(await viewOf(again, r)).toBe(view);
  await again.until(() => again.model(view)?.request?.key === "approved");
  // carol's page never gets it
  const carol = await tab("carol");
  await carol.until(() => carol.surfaces().length > 0);
  expect(carol.surfaces().some((s) => s.startsWith(viewPrefixes.request))).toBe(false);
  expect(await again.act(view, "answer", { value: true })).toEqual({ ok: true });
  expect(await statusOf("bob", r)).toBe("completed");
}, 60_000);
