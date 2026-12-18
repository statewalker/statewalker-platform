// An engine request as a workbench view (statewalker/statewalker-root#788; ADR
// fsm-process-engine-as-fragment, point 6): an open request of a run opens as a view of its own,
// one per member, from the runs and the run surfaces (or `open-request`), is answered or declined
// there, and the run moves on. A run's requests are addressed to its owner: only they, or an
// admin, open and answer one. Driven through the commands and the views' actions, as a page does,
// on the fragment's own test application.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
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
import fsmProcess from "../src/index.js";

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
  return { app, runAs, tab, review, statusOf, viewOf };
}

test("a request opens as its addressee's view, is answered there, and the run moves on", async () => {
  const { runAs, tab, review, statusOf } = await requestsRuntime();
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
