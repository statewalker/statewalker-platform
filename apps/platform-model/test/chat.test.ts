// The chat application (statewalker/statewalker-platform#313): sandclaw's chat-mini on the
// platform. The chat fragment keeps many agent sessions; each turn runs through the assistant
// (its tools, policy, approvals, plugins and model provider), and a view per session shows it.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { localHost } from "@statewalker/core.host.node";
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
} from "@statewalker/fragment.chat/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const RT = "test/chat";

async function chatRuntime() {
  const h = localHost(catalog);
  const run = (command: { id: string }, args: object = {}) =>
    h.api("runtime", RT, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "test",
    application: "org.statewalker.app.chat",
  });
  return { h, run };
}

const last = (r: Json) => String(r.events.at(-1)?.text ?? "");

test("sessions are created, kept apart, and survive a sleep", async () => {
  const { h, run } = await chatRuntime();
  const a = await run(NewSession);
  const b = await run(NewSession, { title: "Second" });
  expect(a.id).not.toBe(b.id);
  expect(last(await run(SendMessage, { id: a.id, text: "tools" }))).toContain("My tools");
  await run(SendMessage, { id: b.id, text: "plugins" });
  h.sleep();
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
  expect(tools).toContain("system.files/read");
  expect(tools).not.toMatch(/org\.statewalker\.chat\//); // no agent drives a chat
  // a write asks; with no page to ask, it is denied
  const denied = await run(SendMessage, {
    id,
    text: 'call system.files/write {"uri":"resource://x/a.md","text":"x"}',
  });
  expect(last(denied)).toMatch(/denied/i);
});

test("sessions are renamed and deleted; the commands are not agents' tools", async () => {
  const { h, run } = await chatRuntime();
  const { id } = await run(NewSession);
  await run(RenameSession, { id, title: "Plans" });
  expect((await run(ListSessions)).sessions[0]).toMatchObject({ id, title: "Plans" });
  await expect(run(RenameSession, { id, title: " " })).rejects.toThrow(/title/i);
  await run(DeleteSession, { id });
  expect((await run(ListSessions)).sessions).toEqual([]);
  await expect(run(SessionHistory, { id })).rejects.toThrow(/no session/i);
  const tools = ((await h.api("runtime", RT, "tools")) as { name: string }[]).map((t) => t.name);
  expect(tools.filter((t) => t.startsWith("org_statewalker_chat"))).toEqual([]);
});

test("the sessions view lists the sessions; a session's view sends what is typed", async () => {
  const { h, run } = await chatRuntime();
  const tab = new Subscriber("tab", h.connect(RT));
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
  expect(await h.api("runtime", RT, "run", "org.statewalker.chat/list", {})).toEqual({
    sessions: [],
  });
  h.sleep();
});

test("the chat speaks the interface language: its one multi-locale sidecar (org.statewalker.chat.l10n)", async () => {
  const { h, run } = await chatRuntime();
  await run(SetSetting, { key: "system.l10n/locale", value: "fr" });
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId } = await run(ShowSessions);
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(tab.model(surfaceId).title).toBe("Discussions");
  expect(tab.model(surfaceId).labels.new).toBe("Nouvelle discussion");
  await run(SetSetting, { key: "system.l10n/locale", value: "ru" });
  await tab.until(() => tab.model(surfaceId).title === "Чаты");
  await expect(run(SendMessage, { id: (await run(NewSession)).id, text: " " })).rejects.toThrow(
    "Нечего отправлять",
  );
  h.sleep();
});

test("each member has their own sessions: another member neither lists nor reads nor changes them", async () => {
  const h = localHost(catalog, { debug: true });
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  const call = async (token: string, method: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: "alice/chat", args }),
      }),
    );
    const json = (await res.json()) as Json;
    if (res.status !== 200) throw new Error(`${res.status} ${JSON.stringify(json)}`);
    return json.value ?? json;
  };
  const run = (token: string, command: { id: string }, args: object = {}) =>
    call(token, "run", command.id, args);
  await call(alice, "create", {
    id: "alice/chat",
    owner: "alice",
    application: "org.statewalker.app.chat",
  });
  await call(alice, "share", "bob", "editor");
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
