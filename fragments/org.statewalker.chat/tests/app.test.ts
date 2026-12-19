// The chat on its own test application (statewalker-platform#338): the fragment, the assistant whose turns it runs (`RunTurn`) and what they require (system.l10n,
// system.workbench, the model proxy). Tested through its commands, as every caller runs them,
// signed in as the runtime's owner: many sessions, each turn through the assistant, a view per
// session, each member's own sessions (its language, with its sidecar: apps/chat's tests).

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import assistant from "@statewalker/fragment.assistant";
import modelProxy from "@statewalker/fragment.model-proxy";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import {
  DeleteSession,
  ListSessions,
  NewSession,
  OpenSession,
  RenameSession,
  SendMessage,
  SessionHistory,
  ShowSessions,
  sessionsView,
  sessionView,
} from "../src/api.js";
import chat from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
async function chatRuntime() {
  const app = await testApplication([l10n, workbench, modelProxy, assistant, chat]);
  return { app, run: app.run as (command: { id: string }, args?: object) => Promise<Json> };
}

const last = (r: Json) => String(r.events.at(-1)?.text ?? "");

test("sessions are created, kept apart, and survive a sleep", async () => {
  const { app, run } = await chatRuntime();
  const a = await run(NewSession);
  const b = await run(NewSession, { title: "Second" });
  expect(a.id).not.toBe(b.id);
  expect(last(await run(SendMessage, { id: a.id, text: "tools" }))).toContain("My tools");
  await run(SendMessage, { id: b.id, text: "plugins" });
  app.sleep();
  const history = await run(SessionHistory, { id: a.id });
  expect(history.events.map((e: Json) => e.role)).toEqual(["user", "agent"]);
  expect((await run(SessionHistory, { id: b.id })).events[0].text).toBe("plugins");
  // the first message names an untitled session; a given title stays
  const { sessions } = await run(ListSessions);
  expect(sessions.map((s: Json) => s.title)).toEqual(["Second", "tools"]); // newest first
  await expect(run(SendMessage, { id: "nope", text: "hi" })).rejects.toThrow(/no session/i);
  await expect(run(SendMessage, { id: a.id, text: "  " })).rejects.toThrow(/nothing/i);
});

test("a session's tools are the agent-exposed commands, under the assistant's policy", async () => {
  const { run } = await chatRuntime();
  const { id } = await run(NewSession);
  const tools = last(await run(SendMessage, { id, text: "tools" }));
  expect(tools).toContain("org.statewalker.assistant/get-context");
  expect(tools).not.toMatch(/org\.statewalker\.chat\//); // no agent drives a chat
  // the assistant's policy: blocking reads blocks them in a chat's turn too
  await run(SetSetting, { key: "org.statewalker.assistant/policy-read", value: "block" });
  const blocked = await run(SendMessage, {
    id,
    text: "call org.statewalker.assistant/get-context",
  });
  expect(last(blocked)).toMatch(/blocked/i);
});

test("sessions are renamed and deleted; the commands are not agents' tools", async () => {
  const { app, run } = await chatRuntime();
  const { id } = await run(NewSession);
  await run(RenameSession, { id, title: "Plans" });
  expect((await run(ListSessions)).sessions[0]).toMatchObject({ id, title: "Plans" });
  await expect(run(RenameSession, { id, title: " " })).rejects.toThrow(/title/i);
  await run(DeleteSession, { id });
  expect((await run(ListSessions)).sessions).toEqual([]);
  await expect(run(SessionHistory, { id })).rejects.toThrow(/no session/i);
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools.filter((t) => t.startsWith("org_statewalker_chat"))).toEqual([]);
});

test("the sessions view lists the sessions; a session's view sends what is typed", async () => {
  const { app, run } = await chatRuntime();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId: list } = await run(ShowSessions);
  expect([sessionsView("test"), sessionsView("")]).toContain(list);
  await tab.until(() => tab.model(list)?.labels);
  expect(tab.model(list).sessions).toEqual([]);
  await tab.act(list, "new");
  await tab.until(() => tab.model(list).sessions.length === 1);
  const id = tab.model(list).sessions[0].id;
  const { surfaceId } = await run(OpenSession, { id });
  expect([sessionView("test", id), sessionView("", id)]).toContain(surfaceId);
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(tab.model(surfaceId).events).toEqual([]);
  await tab.act(surfaceId, "send", { text: "tools" });
  await tab.until(() => (tab.model(surfaceId).events ?? []).length === 2);
  expect(tab.model(surfaceId).events[1].text).toContain("My tools");
  // the list follows: the session is named by its first message
  await tab.until(() => tab.model(list).sessions[0].title === "tools");
  // deleting closes its view
  await tab.act(list, "delete", { id });
  await tab.until(() => tab.model(list).sessions.length === 0);
  expect(await app.run("org.statewalker.chat/list")).toEqual({
    sessions: [],
  });
  app.sleep();
});

test("opening a session's view again brings it to the front, as a file's editor (#347)", async () => {
  const { app, run } = await chatRuntime();
  const tab = new Subscriber("tab", await app.connect());
  const { id } = await run(NewSession);
  const { surfaceId } = await run(OpenSession, { id });
  await tab.until(() => tab.model("workbench")?.focus?.id === surfaceId);
  const first = tab.model("workbench").focus.n;
  await run(ShowSessions); // another view in front
  await run(OpenSession, { id });
  await tab.until(() => tab.model("workbench").focus.n > first);
  expect(tab.model("workbench").focus.id).toBe(surfaceId);
});

test("each member has their own sessions: another member neither lists nor reads nor changes them", async () => {
  const { app } = await chatRuntime();
  await app.call("share", "bob", "editor");
  const run = (user: string, command: { id: string }, args: object = {}) =>
    app.runAs(user, command, args);
  const alice = "test";
  const bob = "bob";
  const { id } = await run(alice, NewSession);
  await run(alice, SendMessage, { id, text: "my secret plans" });
  expect((await run(alice, ListSessions)).sessions.map((s: Json) => s.title)).toEqual([
    "my secret plans",
  ]);
  // bob sees none of them, and cannot reach one by its id
  expect((await run(bob, ListSessions)).sessions).toEqual([]);
  await expect(run(bob, SessionHistory, { id })).rejects.toThrow(/no session/i);
  await expect(run(bob, RenameSession, { id, title: "Mine" })).rejects.toThrow(/no session/i);
  await expect(run(bob, DeleteSession, { id })).rejects.toThrow(/no session/i);
  await expect(run(bob, SendMessage, { id, text: "hi" })).rejects.toThrow(/no session/i);
  // his own are his
  const his = await run(bob, NewSession, { title: "Bob's" });
  expect((await run(bob, ListSessions)).sessions.map((s: Json) => s.id)).toEqual([his.id]);
  expect((await run(alice, SessionHistory, { id })).events).toHaveLength(2);
});

test("a turn streams into the view: busy and the growing text before it ends, events once (#908)", async () => {
  const { app, run } = await chatRuntime();
  const { id } = await run(NewSession);
  const { surfaceId } = await run(OpenSession, { id });
  const tab = new Subscriber("tab", await app.connect());
  await tab.until(() => tab.model(surfaceId)?.labels);
  // what the wire carries for the view, in order
  const frames: { path: string; value: Json }[] = [];
  tab.stub.onFrame((direction, frame) => {
    const u = (frame as { updateDataModel?: { surfaceId: string; path: string; value: Json } })
      .updateDataModel;
    if (direction === "in" && u && u.surfaceId === surfaceId)
      frames.push({ path: u.path, value: structuredClone(u.value) });
  });
  let ended = false;
  const sent = tab.act(surfaceId, "send", { text: "say hello" }).then((r) => {
    ended = true;
    return r;
  });
  // busy and the turn's events so far reach the page while the action runs
  await tab.until(() => tab.model(surfaceId)?.busy === true);
  await tab.until(() =>
    (tab.model(surfaceId)?.current ?? []).some((e: Json) => e.role === "agent"),
  );
  expect(ended).toBe(false);
  expect(tab.model(surfaceId).current[0]).toMatchObject({ role: "user", text: "say hello" });
  expect(await sent).toEqual({ ok: true });
  const agent = (v: Json) =>
    String((Array.isArray(v) ? v : []).find((e: Json) => e.role === "agent")?.text ?? "");
  // the agent's text grew over several writes of `current`, each a whole small value
  const partial = frames.filter((f) => f.path === "/current").map((f) => agent(f.value));
  const grown = [...new Set(partial.filter(Boolean))];
  expect(grown.length).toBeGreaterThan(1);
  for (let i = 1; i < grown.length; i++)
    expect(grown[i]?.startsWith(grown[i - 1] as string)).toBe(true);
  // events written once, at the end, with the whole turn; busy and current cleared
  expect(frames.filter((f) => f.path === "/events")).toHaveLength(1);
  expect(tab.model(surfaceId).events.map((e: Json) => e.role)).toEqual(["user", "agent"]);
  expect(tab.model(surfaceId).busy).toBe(false);
  expect(tab.model(surfaceId).current ?? null).toBeNull();
}, 60_000);
