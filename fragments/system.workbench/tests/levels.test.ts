// What a member may run (statewalker-platform#651): the menus say what each command asks for, and the
// member's own view what they may do, so that the page leaves out the rest; one who only reads runs
// the menus' reading commands from their own view, and nothing else.

import { Subscriber } from "@statewalker/core.host/testing";
import { SESSION_TTL } from "@statewalker/core.sdk/access/tokens";
import { expect, test, vi } from "vitest";
import { dialogsView, PageTabs, ShowWorkbench, WORKBENCH_VIEW } from "../src/api.js";
import { AskOne, Change, Look, start } from "./app.js";

type App = Awaited<ReturnType<typeof start>>;

/** A page of `user`, as it starts: it tells its tabs. */
async function page(app: App, user: string) {
  const sub = new Subscriber(`page-${user}`, await app.connect(user));
  await app.runAs(user, ShowWorkbench);
  await app.runAs(user, PageTabs, { page: `page-${user}`, open: [] });
  await sub.until(() => sub.model(dialogsView(user))?.level);
  await sub.until(() => sub.model(WORKBENCH_VIEW)?.menus);
  return sub;
}

test("the menus say what each command asks for, and a member's view what they may do", async () => {
  const app = await start();
  await app.call("share", "cleo", "viewer");
  const [alice, bob, cleo] = [
    await page(app, "alice"),
    await page(app, "bob"),
    await page(app, "cleo"),
  ];
  const items = cleo
    .model(WORKBENCH_VIEW)
    .menus.bar.flatMap((m: { items: { command: string; access: string }[] }) => m.items);
  const access = (id: string) => items.find((i: { command: string }) => i.command === id)?.access;
  expect(access(Change.id)).toBe("write");
  expect(access(Look.id)).toBe("read");
  expect(alice.model(dialogsView("alice")).level).toBe("admin");
  expect(bob.model(dialogsView("bob")).level).toBe("write");
  expect(cleo.model(dialogsView("cleo")).level).toBe("read");

  // it changes while the page is open
  await app.call("share", "bob", "owner");
  await bob.until(() => bob.model(dialogsView("bob"))?.level === "admin");
  expect(bob.model(dialogsView("bob")).level).toBe("admin");
}, 60_000);

test("one who only reads runs a reading command from their own view, and no other", async () => {
  const app = await start();
  await app.call("share", "cleo", "viewer");
  const cleo = await page(app, "cleo");
  // the shared view takes no action of theirs
  expect(await cleo.act(WORKBENCH_VIEW, "run", { command: Look.id })).toMatchObject({ ok: false });
  const own = dialogsView("cleo");
  expect(await cleo.act(own, "run", { command: Look.id, page: "page-cleo" })).toEqual({ ok: true });
  await cleo.until(() => cleo.model(own)?.focus?.id === "look-cleo");
  expect(cleo.model(own).focus).toMatchObject({ id: "look-cleo", page: "page-cleo" });
  // the runtime refuses what writes, and tells them alone
  await cleo.act(own, "run", { command: Change.id });
  await cleo.until(() => cleo.model(own)?.notifications?.length);
  expect(cleo.model(own).notifications).toEqual([
    expect.objectContaining({ level: "error", message: expect.stringMatching(/may not run/) }),
  ]);
}, 60_000);

test("one who only reads is asked on their page, and answers", async () => {
  const app = await start();
  await app.call("share", "cleo", "viewer");
  const cleo = await page(app, "cleo");
  const own = dialogsView("cleo");
  const answer = app.runAs("cleo", AskOne, {});
  await cleo.until(() => cleo.model(own)?.dialog?.title === "Which one?");
  const { id } = cleo.model(own).dialog;
  expect(await cleo.act(own, "answer", { id, choice: "first" })).toEqual({ ok: true });
  expect(await answer).toEqual({ choice: "first" });
}, 60_000);

test("a run under a session that is over is refused as the action's own outcome", async () => {
  const app = await start();
  await app.call("share", "cleo", "viewer");
  const [bob, cleo] = [await page(app, "bob"), await page(app, "cleo")];
  vi.setSystemTime(Date.now() + 2 * SESSION_TTL);
  try {
    // an unhandled rejection would fail this run
    for (const [sub, view] of [
      [bob, WORKBENCH_VIEW],
      [bob, dialogsView("bob")],
      [cleo, dialogsView("cleo")],
    ] as const)
      expect(await sub.act(view, "run", { command: Look.id })).toMatchObject({ ok: false });
  } finally {
    vi.useRealTimers();
  }
}, 60_000);
