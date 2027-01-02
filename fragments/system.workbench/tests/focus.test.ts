// A view shown from a page's menu while it is open already comes to the front, on that page alone:
// the page names itself with its `run` action, and the workbench tells its member's own view.

import { Subscriber } from "@statewalker/core.host/testing";
import { expect, test } from "vitest";
import {
  dialogsView,
  outlineView,
  PageTabs,
  propertiesView,
  ShowOutline,
  ShowProperties,
  ShowWorkbench,
  WORKBENCH_VIEW,
} from "../src/api.js";
import { NotifyTo, ShowOwn, start } from "./app.js";

const focus = (tab: Subscriber, id: string) => tab.model(id)?.focus;

test("a view shown again from the menu comes to the front on the page that asked", async () => {
  const before = Date.now();
  const app = await start();
  const alice = new Subscriber("alice", await app.connect("alice"));
  const bob = new Subscriber("bob", await app.connect("bob"));
  await app.run(ShowWorkbench);
  await alice.until(() => !!alice.model(WORKBENCH_VIEW));
  await bob.until(() => !!bob.model(WORKBENCH_VIEW));
  const own = dialogsView("alice");

  const show = () => alice.act(WORKBENCH_VIEW, "run", { command: ShowOwn.id, page: "p1" });
  await show();
  await alice.until(() => focus(alice, own)?.id === "own-alice");
  const first = focus(alice, own);
  expect(first).toMatchObject({ id: "own-alice", page: "p1", ran: true });
  // counted from the clock: a page open since before the runtime restarted knows it for new
  expect(first.n).toBeGreaterThan(before);
  // open now: showing it again is a new request
  await show();
  await alice.until(() => focus(alice, own).n > first.n);
  // a page that starts now passes over both
  expect(await app.run(PageTabs, { page: "p9", open: [] })).toMatchObject({
    asked: focus(alice, own).n,
  });

  // no other member is told the view's id, on any view
  await app.run(NotifyTo, { message: "last", user: "bob" });
  await bob.until(() => bob.model(dialogsView("bob"))?.notifications?.length === 1);
  expect(focus(bob, dialogsView("bob"))).toBeFalsy();
  expect(focus(bob, WORKBENCH_VIEW)).toBeFalsy();
  expect(bob.model(own)).toBeUndefined();
}, 60_000);

test("a notification's button brings the view it shows to the front, on its page", async () => {
  const app = await start();
  const alice = new Subscriber("alice", await app.connect("alice"));
  await app.run(NotifyTo, { message: "done", user: "alice" });
  const own = dialogsView("alice");
  await alice.until(() => alice.model(own)?.notifications?.length === 1);
  await alice.act(own, "run", { command: ShowOwn.id, page: "p2" });
  await alice.until(() => focus(alice, own)?.id === "own-alice");
  expect(focus(alice, own)).toMatchObject({ page: "p2" });
}, 60_000);

test("a command that shows no view, or that no page ran, moves nothing", async () => {
  const app = await start();
  const alice = new Subscriber("alice", await app.connect("alice"));
  await app.run(ShowWorkbench);
  await alice.until(() => !!alice.model(WORKBENCH_VIEW));
  await alice.act(WORKBENCH_VIEW, "run", { command: ShowOwn.id });
  await alice.until(() => alice.surfaces().includes("own-alice"));
  await alice.act(WORKBENCH_VIEW, "run", {
    command: NotifyTo.id,
    args: { message: "hi", user: "alice" },
    page: "p1",
  });
  await alice.until(() => alice.model(dialogsView("alice"))?.notifications?.length === 1);
  expect(focus(alice, dialogsView("alice"))).toBeFalsy();
}, 60_000);

test("the Outline panel is the member's who opened it, on the right", async () => {
  const app = await start();
  const alice = new Subscriber("alice", await app.connect("alice"));
  const bob = new Subscriber("bob", await app.connect("bob"));
  await app.run(ShowWorkbench);
  await alice.until(() => !!alice.model(WORKBENCH_VIEW));
  await alice.act(WORKBENCH_VIEW, "run", { command: ShowOutline.id, page: "p1" });
  const view = outlineView("alice");
  await alice.until(() => !!alice.model(view)?.surface);
  expect(alice.model(view)?.surface).toMatchObject({
    title: "Outline",
    icon: "list-tree",
    place: [{ zone: "aside", width: 280 }],
  });
  // and the Properties panel, as it is
  await alice.act(WORKBENCH_VIEW, "run", { command: ShowProperties.id, page: "p1" });
  const properties = propertiesView("alice");
  await alice.until(() => !!alice.model(properties)?.surface);
  expect(alice.model(properties)?.surface).toMatchObject({ title: "Properties" });
  await app.run(NotifyTo, { message: "last", user: "bob" });
  await bob.until(() => bob.model(dialogsView("bob"))?.notifications?.length === 1);
  expect(bob.model(view)).toBeUndefined();
  expect(bob.model(properties)).toBeUndefined();
}, 60_000);
