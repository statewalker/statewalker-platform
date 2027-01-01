// Notifications (#415): a text to everyone shows on the workbench view, every page's; one to a
// member, and one computed per member, show on that member's own view alone (`dialogsView`, served
// to them alone), and a member the function gives nothing is told nothing. A member's
// notification's button runs its command as them; closing one closes it for them alone.

import { Subscriber } from "@statewalker/core.host/testing";
import { expect, test } from "vitest";
import {
  dialogsView,
  Notify,
  noticeOf,
  SetSetting,
  ShowWorkbench,
  WORKBENCH_VIEW,
} from "../src/api.js";
import { NOTIFIER, NotifyKind, NotifySeen, NotifyTo, start, Withdraw } from "./app.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
type Json = any;

const SECRET = "resource://w/secret";

async function members() {
  const app = await start();
  const alice = new Subscriber("alice", await app.connect("alice"));
  const bob = new Subscriber("bob", await app.connect("bob"));
  await app.run(ShowWorkbench);
  const notes = (tab: Subscriber, id: string) =>
    ((tab.model(id) as Json)?.notifications ?? []) as Json[];
  return { app, alice, bob, notes };
}

test("a text to everyone shows on every page; one to a member on theirs alone", async () => {
  const { app, alice, bob, notes } = await members();
  await app.run(NotifyTo, { message: "to all" });
  await bob.until(() => notes(bob, WORKBENCH_VIEW).length === 1);
  await alice.until(() => notes(alice, WORKBENCH_VIEW).length === 1);

  await app.run(NotifyTo, { message: "to bob", user: "bob" });
  await bob.until(() => notes(bob, dialogsView("bob")).length === 1);
  expect(notes(bob, dialogsView("bob"))[0]).toMatchObject({
    level: "info",
    message: "to bob",
    actions: [{ label: "Again", command: NotifyTo.id, args: { message: "again" } }],
  });
  expect(alice.model(dialogsView("bob"))).toBeUndefined();
  expect(notes(alice, WORKBENCH_VIEW).map((n) => n.message)).toEqual(["to all"]);
});

test("the notify command tells whoever runs it, nobody else", async () => {
  const { app, alice, bob, notes } = await members();
  await app.runAs("bob", Notify, { message: "kept for you" });
  await bob.until(() => notes(bob, dialogsView("bob")).length === 1);
  expect(notes(alice, WORKBENCH_VIEW)).toEqual([]);
  expect(notes(bob, WORKBENCH_VIEW)).toEqual([]);
});

test("a text per member: each who sees gets theirs, one who does not is told nothing", async () => {
  const { app, alice, bob, notes } = await members();
  await app.call("setRules", [{ path: SECRET, mode: "hidden", user: "bob" }]);
  await app.run(NotifySeen, { uri: SECRET });
  await alice.until(() => notes(alice, dialogsView("alice")).length === 1);
  expect(notes(alice, dialogsView("alice"))[0]).toMatchObject({
    level: "warning",
    message: "alice sees it",
  });
  // bob is told nothing, on no view
  await app.run(NotifySeen, { uri: "resource://w/open" });
  await bob.until(() => notes(bob, dialogsView("bob")).length === 1);
  expect(notes(bob, dialogsView("bob")).map((n) => n.message)).toEqual(["bob sees it"]);
  expect(notes(bob, WORKBENCH_VIEW)).toEqual([]);
  expect(alice.model(dialogsView("bob"))).toBeUndefined();
  expect(bob.model(dialogsView("alice"))).toBeUndefined();
});

test("a member's notification: its button runs as them, closing it closes theirs alone", async () => {
  const { app, alice, bob, notes } = await members();
  await app.run(NotifyTo, { message: "to bob", user: "bob" });
  await app.run(NotifyTo, { message: "to alice", user: "alice" });
  await bob.until(() => notes(bob, dialogsView("bob")).length === 1);
  await alice.until(() => notes(alice, dialogsView("alice")).length === 1);
  const mine = notes(bob, dialogsView("bob"))[0];
  // its button: NotifyTo run as bob, an editor (a text to everyone)
  await bob.act(dialogsView("bob"), "run", {
    command: mine.actions[0].command,
    args: mine.actions[0].args,
  });
  await alice.until(() => notes(alice, WORKBENCH_VIEW).some((n) => n.message === "again"));
  await bob.act(dialogsView("bob"), "dismiss", { id: mine.id });
  await bob.until(() => notes(bob, dialogsView("bob")).length === 0);
  // alice's own stays, and she cannot close bob's (his view is not hers to act on)
  expect(notes(alice, dialogsView("alice"))).toHaveLength(1);
});

test("a member's button that fails tells that member alone", async () => {
  const { app, alice, bob, notes } = await members();
  await app.run(NotifyTo, { message: "to bob", user: "bob" });
  await bob.until(() => notes(bob, dialogsView("bob")).length === 1);
  await bob.act(dialogsView("bob"), "run", { command: "test.notifier/missing" });
  await bob.until(() => notes(bob, dialogsView("bob")).some((n) => n.level === "error"));
  expect(notes(alice, WORKBENCH_VIEW)).toEqual([]);
  expect(notes(bob, WORKBENCH_VIEW)).toEqual([]);
});

test("a kind's setting: shown, listed alone (quiet), or not kept at all", async () => {
  const { app, alice, notes } = await members();
  const set = (value: string) => app.run(SetSetting, { key: `${NOTIFIER}/kind`, value });
  await app.run(NotifyKind, { message: "shown" });
  await alice.until(() => notes(alice, WORKBENCH_VIEW).length === 1);
  await set("off");
  await app.run(NotifyKind, { message: "dropped" });
  await set("bell");
  await app.run(NotifyKind, { message: "listed" });
  await alice.until(() => notes(alice, WORKBENCH_VIEW).length === 2);
  expect(notes(alice, WORKBENCH_VIEW).map((n) => [n.message, n.quiet])).toEqual([
    ["shown", undefined],
    ["listed", true],
  ]);
});

test("one of the same key takes the place of the last, and is taken back once it is over", async () => {
  const { app, bob, notes } = await members();
  const texts = () => notes(bob, dialogsView("bob")).map((n) => n.message);
  await app.run(NotifyTo, { message: "other", user: "bob" });
  await app.run(NotifyTo, { message: "one", user: "bob", key: "q" });
  await app.run(NotifyTo, { message: "two", user: "bob", key: "q" });
  await bob.until(() => texts().join() === "other,two");
  // everyone's of that key is another one
  await app.run(Withdraw, { key: "q" });
  await app.run(Withdraw, { key: "q", user: "bob" });
  await bob.until(() => texts().join() === "other");
  // named to the pages, whose own list holds it still
  const gone = () => (bob.model(dialogsView("bob")) as Json).withdrawn;
  await bob.until(() => gone().length === 1);
  expect(gone()[0]).toMatch(/^note-\d+@\d+$/);
});

test("a failure's notice has its message, and the buttons its declared error gives", () => {
  const button = { label: "Choose a model", command: "system.workbench/settings" };
  const failure = (data: unknown) => Object.assign(new Error("No model"), { data });
  expect(noticeOf(failure({ why: "", actions: [button, { label: "no command" }, null] }))).toEqual({
    message: "No model",
    actions: [button],
  });
  expect(noticeOf(failure({ actions: "x" }))).toEqual({ message: "No model" });
  expect(noticeOf("gone")).toEqual({ message: "gone" });
});
