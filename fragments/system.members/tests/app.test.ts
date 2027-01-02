// The members fragment on its own test application: who sees the list, who changes it, and the Team
// view of an owner, a viewer, and someone taken off while their page is open.

import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { commandsOf } from "@statewalker/core.sdk";
import { asAgent, issueToken } from "@statewalker/core.sdk/access/tokens";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, ShowWorkbench, WORKBENCH_VIEW } from "@statewalker/system.workbench/api";
import { expect, test, vi } from "vitest";
import * as api from "../src/api.js";
import members from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
type Json = any;

async function team() {
  const app = await testApplication([l10n, workbench, members], { owner: "alice" });
  const page = async (user: string) => {
    const tab = new Subscriber(user, await app.connect(user));
    const { surfaceId } = (await app.runAs(user, api.ShowTeam, {})) as { surfaceId: string };
    await tab.until(() => tab.model(surfaceId)?.labels);
    return { tab, id: surfaceId, model: () => tab.model(surfaceId) as Json };
  };
  return { app, m: commandsOf(app, api), page };
}
const lines = (rows: Json[]) => rows.map((r) => `${r.name}: ${r.detail}`);

test("an owner lets people in, changes a role and takes it back; it survives a sleep", async () => {
  const { app, m } = await team();
  await m.setRole({ name: " bob ", role: "viewer" });
  await m.setRole({ name: "bob", role: "editor" });
  app.sleep();
  expect(await m.listMembers({})).toEqual({
    members: [
      { name: "alice", role: "owner", fixed: true, here: false },
      { name: "bob", role: "editor", fixed: false, here: false },
    ],
  });
  expect(await app.runAs("bob", api.ListMembers, {})).toMatchObject({ members: [{}, {}] });
  expect(await m.removeMember({ name: "bob", confirm: false })).toEqual({ removed: true });
  await expect(app.runAs("bob", api.ListMembers, {})).rejects.toThrow();
}, 60_000);

test("refused: the owner's role, one's own, a stranger's removal, an editor, an agent", async () => {
  const { app, m } = await team();
  await m.setRole({ name: "bob", role: "editor" });
  await m.setRole({ name: "carol", role: "owner" });
  await expect(m.removeMember({ name: "zoe", confirm: false })).rejects.toThrow("not in the team");
  await expect(m.setRole({ name: " ", role: "viewer" })).rejects.toThrow(/1 to 200/);
  const as = (user: string, name: string) =>
    app.runAs(user, api.RemoveMember, { name, confirm: false });
  await expect(as("carol", "alice")).rejects.toThrow("owns this workspace");
  await expect(as("carol", "carol")).rejects.toThrow("your own access");
  await expect(as("bob", "carol")).rejects.toThrow();
  const agent = asAgent(await app.host.login("alice"), "assistant");
  const res = await app.host.fetch(
    new Request("http://local/api/runtime/run", {
      method: "POST",
      headers: { authorization: `Bearer ${agent}` },
      body: JSON.stringify({
        name: app.runtime,
        args: [api.SetRole.id, { name: "eve", role: "owner" }],
      }),
    }),
  );
  expect(res.status).toBe(403);
  expect((await m.listMembers({})).members.map((x) => x.name)).toEqual(["alice", "bob", "carol"]);
}, 60_000);

test("the owner's view adds someone, switches their role, and asks before removing", async () => {
  const { app, m, page } = await team();
  await app.run(ShowWorkbench, {});
  const { tab, id, model } = await page("alice");
  await tab.until(() => model().fixed?.length === 1 && model().fixed[0].detail.includes("here"));
  expect(model()).toMatchObject({ title: "Team", others: [], form: [{}] });
  expect(lines(model().fixed)).toEqual(["alice: Owner · you · here now"]);
  expect(model().alone).toBe("Nobody else has access yet.");

  await tab.act(id, "add");
  await tab.until(() => model().status === "Type a name first.");
  await tab.write(id, "/name", "bob");
  await tab.write(id, "/role", ["editor"]);
  expect(await tab.act(id, "add")).toEqual({ ok: true });
  await tab.until(() => model().others.length === 1 && model().status);
  expect(lines(model().others)).toEqual(["bob: Editor"]);
  expect(model()).toMatchObject({ name: "", status: "bob: Editor", alone: "" });

  const [row] = model().others;
  expect(row.switch).toBe("Make viewer");
  await tab.act(id, "role", { name: row.name, role: row.next });
  await tab.until(() => model().others[0].detail === "Viewer");

  const answer = async (choice: string) => {
    const dialog = () => (tab.model(dialogsView("alice")) as Json)?.dialog;
    const acting = tab.act(id, "remove", { name: "bob" });
    await tab.until(() => dialog()?.title === "Remove bob from the team?");
    await tab.act(dialogsView("alice"), "answer", { id: dialog().id, choice, values: {} });
    await acting;
  };
  await answer("cancel");
  expect((await m.listMembers({})).members).toHaveLength(2);
  await answer("remove");
  await tab.until(() => model().others.length === 0);
  expect(model().status).toBe("bob no longer has access.");
}, 60_000);

test("a viewer reads the list without the form; promoted, they get it; removed, nothing", async () => {
  const { app, m, page } = await team();
  await m.setRole({ name: "bob", role: "viewer" });
  await m.setRole({ name: "carol", role: "editor" });
  const bob = await page("bob");
  await bob.tab.until(() => bob.model().fixed?.length === 3);
  expect(bob.model()).toMatchObject({ others: [], form: [] });
  expect(bob.model().intro).toBe("Only an owner can change this list.");
  expect(lines(bob.model().fixed)).toContain("bob: Viewer · you · here now");
  expect(bob.model().you).toEqual([]); // a viewer's page runs no action

  // what a page asks for as it starts, also a viewer's
  await expect(app.runAs("bob", ShowWorkbench, {})).resolves.toBeDefined();

  // someone coming and leaving shows by itself
  const alice = await page("alice");
  await bob.tab.until(() => bob.model().fixed[0].detail === "Owner · here now");
  expect(alice.tab.model(bob.id)).toBeUndefined();
  // made an owner elsewhere (the runtime's own `share`): their page connects again (a browser's
  // does by itself), with the form and the right to use it
  await app.call("share", "bob", "owner");
  const owner = await page("bob");
  await owner.tab.until(() => owner.model().form.length === 1 && owner.model().others.length === 1);
  await alice.tab.until(() => lines(alice.model().others)[0] === "bob: Owner · here now");
  expect(await owner.tab.act(owner.id, "remove", { name: "alice" })).toMatchObject({ ok: true });

  await m.removeMember({ name: "bob", confirm: false });
  await alice.tab.until(() => alice.model().others.length === 1);
  await expect(app.connect("bob")).rejects.toThrow();
}, 60_000);

test("a member leaves once they confirm; the owner and an agent do not", async () => {
  const { app, m, page } = await team();
  await app.run(ShowWorkbench, {});
  await m.setRole({ name: "bob", role: "editor" });
  await expect(app.runAs("alice", api.LeaveTeam, { confirm: false })).rejects.toThrow("owns");
  const agent = asAgent(await app.host.login("bob"), "assistant");
  const res = await app.host.fetch(
    new Request("http://local/api/runtime/run", {
      method: "POST",
      headers: { authorization: `Bearer ${agent}` },
      body: JSON.stringify({ name: app.runtime, args: [api.LeaveTeam.id, { confirm: false }] }),
    }),
  );
  expect(res.status).toBe(403);

  const bob = await page("bob");
  await bob.tab.until(() => bob.model().you?.length === 1);
  const answer = async (choice: string) => {
    const dialog = () => (bob.tab.model(dialogsView("bob")) as Json)?.dialog;
    const acting = bob.tab.act(bob.id, "leave");
    await bob.tab.until(() => dialog()?.title === "Leave this workspace?");
    await bob.tab.act(dialogsView("bob"), "answer", { id: dialog().id, choice, values: {} });
    return acting;
  };
  await answer("cancel");
  expect((await m.listMembers({})).members).toHaveLength(2);
  // the page's connection closes with the access: the answer may never arrive
  void answer("leave").catch(() => {});
  await vi.waitFor(async () => expect((await m.listMembers({})).members).toHaveLength(1), 10_000);
  await expect(app.connect("bob")).rejects.toThrow();
}, 60_000);

test("leaving with a key gives up the key's access; through a team, nobody leaves alone", async () => {
  const { app, m } = await team();
  const enroll = (name: string, key: string) =>
    app.host.api("profile", name, "enroll", key, { id: key, expires: Date.now() + 60_000 });
  await m.setRole({ name: "crew", role: "editor" }); // a team
  await enroll("alice", "a1");
  await enroll("bob", "b1");
  await m.setRole({ name: "bob", role: "editor" });
  const leave = async (name: string, more: { person?: string; teams?: string[] }) => {
    const token = issueToken(app.host.env.AUTH_SECRET_KEY as string, name, more);
    const res = await app.host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: app.runtime, args: [api.LeaveTeam.id, { confirm: false }] }),
      }),
    );
    return res.status;
  };
  await leave("bob", { person: "b1" });
  const names = async () => (await m.listMembers({})).members.map((r) => r.name);
  expect(await names()).toEqual(["alice", "crew"]);
  expect(await leave("bob", { person: "b1" })).toBe(403);
  expect(await leave("carl", { teams: ["crew"] })).toBe(403);
  expect(await names()).toEqual(["alice", "crew"]);
}, 60_000);

test("where people sign in with keys, the team shows names and keeps keys", async () => {
  const { app, m, page } = await team();
  const enroll = (name: string, key: string) =>
    app.host.api("profile", name, "enroll", key, { id: key, expires: Date.now() + 60_000 });
  await enroll("alice", "a1");
  await enroll("bob", "b1");
  await expect(m.setRole({ name: "zoe", role: "viewer" })).rejects.toThrow("invite link first");
  const { members: rows } = await m.setRole({ name: "bob", role: "viewer" });
  expect(rows.map((r) => r.name)).toEqual(["alice", "bob"]);
  expect(await app.host.api("runtime", app.runtime, "share", "bob", "editor")).toEqual({
    "key:b1": "write",
  });
  const { tab, id, model } = await page("alice");
  await tab.until(() => model().others?.length === 1);
  expect(lines(model().others)).toEqual(["bob: Editor"]);
  // the view says why a name is refused, and keeps it to be corrected
  await tab.write(id, "/name", "zoe");
  await tab.act(id, "add");
  await tab.until(() => model().status);
  expect(model()).toMatchObject({ name: "zoe" });
  expect(model().status).toContain('"zoe"');
  expect(await m.removeMember({ name: "bob", confirm: false })).toEqual({ removed: true });
  expect((await m.listMembers({})).members.map((r) => r.name)).toEqual(["alice"]);
}, 60_000);

/** Answers the question on `user`'s page, once it is there: `title` is its title. */
async function answer(tab: Subscriber, user: string, title: string, choice = "yes") {
  const box = dialogsView(user);
  // biome-ignore lint/suspicious/noExplicitAny: a view's data
  const dialog = (): any => tab.model(box)?.dialog;
  await tab.until(() => dialog()?.title === title);
  await tab.act(box, "answer", { id: dialog().id, choice, values: {} });
}

test("an owner follows the invites and cancels one; nobody else reads them", async () => {
  const { app, m, page } = await team();
  await m.setRole({ name: "bob", role: "editor" });
  const record = (id: string, name: string) =>
    app.host.api(
      "runtime",
      app.runtime,
      "recordInvite",
      { id, name, level: "read", expires: Date.now() + 60_000 },
      "alice",
    );
  await record("i1", "cleo");
  await record("i2", "dan");
  const { tab, id, model } = await page("alice");
  await tab.until(() => model().waiting === 2);
  expect(model().invites["invite.open"]).toBe("Invite someone");
  // an editor's view says nothing of them, and the commands refuse them
  const bob = await page("bob");
  await bob.tab.until(() => bob.model().fixed?.length === 1);
  expect(bob.model()).toMatchObject({ invites: null, waiting: 0 });
  await expect(app.runAs("bob", api.ListInvitations, {})).rejects.toThrow();
  await expect(app.runAs("bob", api.ShowInvitations, {})).rejects.toThrow();

  expect(await tab.act(id, "invitations", { page: "p1" })).toEqual({ ok: true });
  const log = () => tab.model(api.invitationsView("alice")) as Json;
  await tab.until(() => log()?.invitations?.length === 2);
  await app.run(ShowWorkbench);
  const kept = tab.act(api.invitationsView("alice"), "cancel", { id: "i1" });
  await answer(tab, "alice", "Cancel the invite for cleo?", "cancel");
  await kept;
  expect(model().waiting).toBe(2);
  const ended = tab.act(api.invitationsView("alice"), "cancel", { id: "i1" });
  await answer(tab, "alice", "Cancel the invite for cleo?");
  await ended;
  await tab.until(() => model().waiting === 1);
  await tab.until(() => log().invitations.some((i: Json) => i.state === "cancelled"));
  expect(log().invitations.find((i: Json) => i.id === "i1")).toMatchObject({
    name: "cleo",
    role: "viewer",
    by: "alice",
    state: "cancelled",
    endedBy: "alice",
  });
  // another owner reads the same
  await m.setRole({ name: "carol", role: "owner" });
  const carol = await page("carol");
  await carol.tab.act(carol.id, "invitations", {});
  await carol.tab.until(
    () => (carol.tab.model(api.invitationsView("carol")) as Json)?.invitations?.length === 2,
  );
}, 60_000);

test("a name is found in small letters, on a host whose people sign in with keys", async () => {
  const { app, m } = await team();
  const takes = (name: string, key: string) =>
    (app.host.env as Json).PROFILE.getByName(name).call("enroll", [
      key,
      { id: `invite-${name}`, expires: Date.now() + 60_000 },
    ]);
  await takes("alice", "key-of-alice");
  await takes("bob", "key-of-bob");
  await expect(m.setRole({ name: "Zoe", role: "viewer" })).rejects.toThrow(
    'Nobody called "Zoe" has joined yet',
  );
  const { members: all } = await m.setRole({ name: "Bob", role: "editor" });
  expect(all.map((x) => x.name)).toEqual(["alice", "bob"]);
}, 60_000);

test("whoever invited a person hears how they answered, and a member what they may do now", async () => {
  const { app, m, page } = await team();
  await app.run(ShowWorkbench, {});
  await m.setRole({ name: "bob", role: "viewer" });
  const alice = await page("alice");
  await page("bob");
  const said = ({ tab }: typeof alice, user: string) =>
    ((tab.model(dialogsView(user)) as Json)?.notifications ?? []).map((n: Json) => n.message);
  const runtime = (method: string, ...args: unknown[]) =>
    app.host.api("runtime", app.runtime, method, ...args);
  for (const [id, name] of [
    ["i1", "cleo"],
    ["i2", "dan"],
  ])
    await runtime(
      "recordInvite",
      { id, name, level: "read", expires: Date.now() + 60_000 },
      "alice",
    );
  await runtime("answerInvite", "i1", "accepted");
  await runtime("answerInvite", "i2", "declined");
  await m.setRole({ name: "bob", role: "editor" });
  await alice.tab.until(() => said(alice, "alice").length === 2);
  expect(said(alice, "alice").sort()).toEqual([
    "cleo joined this workspace.",
    "dan declined your invitation.",
  ]);
  // their page connects again, with what they may do now
  const again = await page("bob");
  await app.runAs("bob", ShowWorkbench, {});
  await again.tab.until(() => said(again, "bob").length === 1);
  expect(said(again, "bob")).toEqual(["You can now change what is in this workspace."]);
}, 60_000);

test("the Team view is found by what people look for: to invite", async () => {
  const { app } = await team();
  await app.run(ShowWorkbench, {});
  const tab = new Subscriber("alice", await app.connect("alice"));
  await tab.until(() => tab.model(WORKBENCH_VIEW)?.menus);
  const view = tab.model(WORKBENCH_VIEW)?.menus.bar.find((m: Json) => m.id === "view");
  const item = view.items.find((i: Json) => i.command === api.ShowTeam.id);
  expect(item.keywords).toContain("invite");
}, 60_000);
