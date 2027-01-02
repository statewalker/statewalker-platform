// The chat application (statewalker/statewalker-platform#313): sandclaw's chat-mini on the
// platform. The chat fragment keeps many agent sessions; each turn runs through the assistant on
// statewalker-ai's agents, and a view per session shows it. Here on plain Node, which runs no
// agents: a turn says so. Turns on the harness: tests/agents.test.ts.

import { Subscriber } from "@statewalker/core.host/testing";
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
import { SetSetting, ShowWorkbench, WORKBENCH_VIEW } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";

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

test("sessions are created, kept apart, and survive a sleep; where no agents run a turn says why", async () => {
  const { h, run } = await chatRuntime();
  const a = await run(NewSession);
  const b = await run(NewSession, { title: "Second" });
  expect(a.id).not.toBe(b.id);
  await expect(run(SendMessage, { id: a.id, text: "hello" })).rejects.toThrow(/unavailable/);
  h.sleep();
  expect((await run(SessionHistory, { id: a.id })).events).toEqual([]);
  const { sessions } = await run(ListSessions);
  expect(sessions.map((s: Json) => s.id).sort()).toEqual([a.id, b.id].sort());
  await expect(run(SendMessage, { id: "nope", text: "hi" })).rejects.toThrow(/no session/i);
  await expect(run(SendMessage, { id: a.id, text: "  " })).rejects.toThrow(/nothing/i);
});

test("sessions are renamed and deleted; the commands are not agents' tools", async () => {
  const { h, run } = await chatRuntime();
  const { id } = await run(NewSession);
  await run(RenameSession, { id, title: "Plans" });
  expect((await run(ListSessions)).sessions[0]).toMatchObject({ id, title: "Plans" });
  await expect(run(RenameSession, { id, title: " " })).rejects.toThrow(/title/i);
  await run(DeleteSession, { id, confirm: false });
  expect((await run(ListSessions)).sessions).toEqual([]);
  await expect(run(SessionHistory, { id })).rejects.toThrow(/no session/i);
  const tools = ((await h.api("runtime", RT, "tools")) as { name: string }[]).map((t) => t.name);
  expect(tools.filter((t) => t.startsWith("org_statewalker_chat"))).toEqual([]);
  expect(tools).toContain("system_files__read");
});

/** Answers the question on the page once it is there. */
async function yes(tab: Subscriber, title: string) {
  const dialog = () => tab.model(WORKBENCH_VIEW)?.dialog as Json;
  await tab.until(() => dialog()?.title === title);
  await tab.act(WORKBENCH_VIEW, "answer", { id: dialog().id, choice: "yes", values: {} });
}

test("the sessions view lists the sessions; a session's view shows why a turn cannot run", async () => {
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
  await tab.act(surfaceId, "send", { text: "hello" });
  await tab.until(() => /unavailable/.test(String(tab.model(surfaceId)?.status ?? "")));
  expect(tab.model(surfaceId).events).toEqual([]);
  // deleting closes its view
  await run(ShowWorkbench);
  const gone = tab.act(list, "delete", { id });
  await yes(tab, "Delete “hello”?");
  await gone;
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
  const { id } = await run(alice, NewSession, { title: "my secret plans" });
  expect((await run(alice, ListSessions)).sessions.map((s: Json) => s.title)).toEqual([
    "my secret plans",
  ]);
  // bob sees none of them, and cannot reach one by its id
  expect((await run(bob, ListSessions)).sessions).toEqual([]);
  await expect(run(bob, SessionHistory, { id })).rejects.toThrow(/no session/i);
  await expect(run(bob, RenameSession, { id, title: "Mine" })).rejects.toThrow(/no session/i);
  await expect(run(bob, DeleteSession, { id, confirm: false })).rejects.toThrow(/no session/i);
  await expect(run(bob, SendMessage, { id, text: "hi" })).rejects.toThrow(/no session/i);
  // his own are his
  const his = await run(bob, NewSession, { title: "Bob's" });
  expect((await run(bob, ListSessions)).sessions.map((s: Json) => s.id)).toEqual([his.id]);
});
