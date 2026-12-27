// What a member's pages keep of the views they draw: it reaches the page loaded again and their
// other pages, and no other member (statewalker-platform#746).

import { Subscriber } from "@statewalker/core.host/testing";
import { viewStateId } from "@statewalker/core.sdk/views";
import { expect, test } from "vitest";
import { KeepViewState, OpenViewStates } from "../src/api.js";
import { start } from "./app.js";

const VIEW = "editor:resource://w/a.md";
const state = { scroll: { "0": [1500, 0] }, editor: { main: 0 } };

test("a view's state is in a view object of its member's, there again for the next page", async () => {
  const app = await start();
  const id = viewStateId("alice", VIEW);
  const port = await app.connect("alice");
  const first = new Subscriber("page-1", port);
  await first.until(() => true);
  expect(await app.run(KeepViewState, { view: VIEW, state, page: "page-1" })).toEqual({
    kept: true,
  });
  await first.until(() => first.model(id)?.page === "page-1");
  expect(first.model(id)).toMatchObject({ view: VIEW, state });

  // a later one reaches the page open too
  const second = new Subscriber("page-2", await app.connect("alice"));
  await second.until(() => second.model(id)?.state);
  await app.run(KeepViewState, { view: VIEW, state: { zoom: 2 }, page: "page-2" });
  await first.until(() => first.model(id)?.page === "page-2");
  expect(first.model(id).state).toEqual({ zoom: 2 });
}, 60_000);

test("a member's state is never another's; one who only reads has their own", async () => {
  const app = await start();
  await app.call("share", "cleo", "viewer");
  const alice = new Subscriber("a", await app.connect("alice"));
  const cleo = new Subscriber("c", await app.connect("cleo"));
  await app.run(KeepViewState, { view: VIEW, state: { of: "alice" } });
  await app.runAs("cleo", KeepViewState, { view: VIEW, state: { of: "cleo" } });
  await alice.until(() => alice.model(viewStateId("alice", VIEW))?.state);
  await cleo.until(() => cleo.model(viewStateId("cleo", VIEW))?.state);
  expect(cleo.model(viewStateId("cleo", VIEW)).state).toEqual({ of: "cleo" });
  expect(cleo.surfaces()).not.toContain(viewStateId("alice", VIEW));
  expect(alice.surfaces()).not.toContain(viewStateId("cleo", VIEW));
  expect(await app.runAs("cleo", OpenViewStates)).toEqual({
    opened: [viewStateId("cleo", VIEW)],
  });

  // removed from the runtime and back, they start afresh
  await app.call("share", "cleo", null);
  await app.call("share", "cleo", "viewer");
  expect(await app.runAs("cleo", OpenViewStates)).toEqual({ opened: [] });
  expect(await app.run(OpenViewStates)).toEqual({ opened: [viewStateId("alice", VIEW)] });
}, 60_000);
