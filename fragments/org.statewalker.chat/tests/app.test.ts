// The chat on its own test application (statewalker-platform#338) on plain Node: the fragment,
// the assistant whose turns it runs (`RunTurn`) and what they require (system.l10n,
// system.workbench, system.agents). Tested through its commands, as every caller runs them, signed
// in as the runtime's owner: many sessions, a view per session, each member's own sessions. Plain
// Node runs no agents (the ADR platform-ai-on-statewalker-ai), so a turn says so plainly; turns on
// the harness, a chat session's thread, streaming and compaction: apps/chat/tests/agents.test.ts.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { command, commandToken, defineFragment, provide, withServer } from "@statewalker/core.sdk";
import { agentOf } from "@statewalker/core.sdk/access";
import { s } from "@statewalker/core.sdk/schema";
import { viewStateId } from "@statewalker/core.sdk/views";
import assistantRuntime from "@statewalker/fragment.assistant";
import {
  AgentRunHooks,
  Drafts,
  Questions,
  type SessionEvent,
  Transcripts,
  UndoRun,
  WaitingCalls,
} from "@statewalker/fragment.assistant/api";
import { server as assistantServer } from "@statewalker/fragment.assistant/server";
import buildRuntime from "@statewalker/fragment.build";
import { server as buildServer } from "@statewalker/fragment.build/server";
import collections from "@statewalker/fragment.collections";
import { ChangeCollection, MakeCollection } from "@statewalker/fragment.collections/api";
import markdownRuntime from "@statewalker/fragment.markdown";
import { server as markdownServer } from "@statewalker/fragment.markdown/server";
import agentsRuntime from "@statewalker/system.agents";
import { Agents } from "@statewalker/system.agents/api";
import agentsPackage from "@statewalker/system.agents/package.json" with { type: "json" };
import { server as agentsServer } from "@statewalker/system.agents/server";
import filesRuntime from "@statewalker/system.files";
import { BELOW_FILE, OpenResource, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import {
  dialogsView,
  FindThings,
  SetSetting,
  ShowWorkbench,
} from "@statewalker/system.workbench/api";
import { type FilesApi, readText, writeText } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import {
  AskAbout,
  AskNew,
  Chats,
  DeleteSession,
  DRAFT,
  FindFiles,
  FindSessions,
  KeepAnswer,
  LastChat,
  LetGo,
  ListSessions,
  NameFiles,
  NewSession,
  OpenSession,
  PageChat,
  PointAt,
  RenameSession,
  RestOn,
  RestoreSession,
  ReviewChanges,
  SendMessage,
  SessionHistory,
  SetMode,
  ShowAnswer,
  ShowReviews,
  ShowSessions,
  StartChat,
  StopSession,
  sessionsView,
  sessionView,
  UndoTurn,
} from "../src/api.js";
import { keptOf } from "../src/keep.js";

// each fragment's runtime half and its server part, paired (this one by its package's entries)
const chat = await fragmentPackage(new URL("..", import.meta.url));
const files = withServer(filesRuntime, filesServer);
const assistant = withServer(assistantRuntime, assistantServer);

// system.agents' halves are built apart: its runtime half, its server part, its version
const agents = withServer(agentsRuntime, agentsServer, { version: agentsPackage.version });

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

async function chatRuntime(harness = agents, ...more: ReturnType<typeof defineFragment>[]) {
  const app = await testApplication([l10n, workbench, harness, assistant, chat, ...more] as never);
  return { app, run: app.run as (command: { id: string }, args?: object) => Promise<Json> };
}

test("sessions are created, kept apart, and survive a sleep; where no agents run a turn says why", async () => {
  const { app, run } = await chatRuntime();
  const a = await run(NewSession);
  const b = await run(NewSession, { title: "Second" });
  expect(a.id).not.toBe(b.id);
  await expect(run(SendMessage, { id: a.id, text: "hello" })).rejects.toMatchObject({
    code: "unavailable",
  });
  app.sleep();
  expect((await run(SessionHistory, { id: a.id })).events).toEqual([]);
  const { sessions } = await run(ListSessions);
  expect(sessions.map((s: Json) => s.id).sort()).toEqual([a.id, b.id].sort());
  expect(sessions.find((s: Json) => s.id === b.id).title).toBe("Second");
  await expect(run(SendMessage, { id: "nope", text: "hi" })).rejects.toMatchObject({
    code: "not-found",
  });
  await expect(run(SendMessage, { id: a.id, text: "  " })).rejects.toMatchObject({ code: "empty" });
});

/** Keeps what was said in a session, as a turn does. */
const Said = commandToken("test.said/keep", {
  title: "Keep",
  input: { id: s.string(), text: s.string() },
  output: s.unknown(),
});
/** Says something to the assistant itself, as its simple view and its `Send` keep it. */
const Say = commandToken("test.said/say", {
  title: "Say",
  input: { text: s.string() },
  output: s.unknown(),
});
const Again = commandToken("test.said/again", {
  title: "Say again",
  input: { events: s.array(s.unknown()) },
  output: s.unknown(),
});
const said = defineFragment({
  id: "test.said",
  requires: [Transcripts],
  contributes: [
    // a take-over that was cut short before the assistant let the events go
    command(Again, (ctx, { events }) =>
      ctx
        .get(Transcripts)
        .append(String(ctx.runtime.principal().user ?? ""), events as SessionEvent[]),
    ),
    command(Say, (ctx, { text }) =>
      ctx.get(Transcripts).append(String(ctx.runtime.principal().user ?? ""), [
        { role: "user", text: String(text), at: 5 },
        { role: "agent", text: `answer to ${text}`, at: 6 },
      ]),
    ),
  ],
});

test("the assistant's old conversation is kept as one of the member's chats, once", async () => {
  const { app, run } = await chatRuntime(agents, said);
  await app.call("share", "bob", "write");
  await run(Say, { text: "plan the trip" });
  await run(NewSession, { title: "Other" });
  // two reads at once take it over once
  const [{ sessions }] = await Promise.all([run(ListSessions), run(ListSessions)]);
  const own = sessions.filter((one: Json) => one.own);
  expect(own).toEqual([expect.objectContaining({ title: "plan the trip", created: 5 })]);
  const { id } = own[0];
  const texts = async () => (await run(SessionHistory, { id })).events.map((e: Json) => e.text);
  expect(await texts()).toEqual(["plan the trip", "answer to plan the trip"]);
  expect(((await app.runAs("bob", ListSessions)) as Json).sessions).toEqual([]);
  // what is said to the assistant later goes on in it, in an open list too
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowSessions);
  await tab.until(() => tab.model(surfaceId)?.sessions?.length === 2);
  await run(Say, { text: "and back" });
  await expect.poll(texts).toHaveLength(4);
  app.sleep();
  expect((await run(ListSessions)).sessions).toHaveLength(2);
  expect(await texts()).toHaveLength(4);
  // the same events again, one of them new: only that one is added
  const { events } = await run(SessionHistory, { id });
  await run(Again, { events: [...events, { role: "user", text: "and then", at: 9 }] });
  await run(ListSessions);
  expect((await texts()).slice(3)).toEqual(["answer to and back", "and then"]);
});

test("Last Chat opens the chat last used, a new one when there is none", async () => {
  const { run } = await chatRuntime();
  const { surfaceId } = await run(LastChat);
  const { sessions } = await run(ListSessions);
  expect(sessions).toHaveLength(1);
  expect(surfaceId).toBe(sessionView("test", sessions[0].id));
  expect((await run(LastChat)).surfaceId).toBe(surfaceId);
  const { surfaceId: next } = await run(NewSession);
  expect((await run(LastChat)).surfaceId).toBe(next);
});

test("a chat where nothing was said is opened again, not one more; a named one is left alone", async () => {
  const { run } = await chatRuntime();
  await run(NewSession, { title: "Plans" });
  const { surfaceId } = await run(StartChat);
  expect((await run(ListSessions)).sessions).toHaveLength(2);
  expect((await run(StartChat)).surfaceId).toBe(surfaceId);
  const { sessions } = await run(ListSessions);
  expect(sessions).toHaveLength(2);
  const { id } = sessions.find((s: Json) => sessionView("test", s.id) === surfaceId);
  // once it has a name it is a chat of its own
  await run(RenameSession, { id, title: "Trip" });
  expect((await run(StartChat)).surfaceId).not.toBe(surfaceId);
});

test("a page that starts opens its chat, and leaves the member's other pages where they are", async () => {
  const { app, run } = await chatRuntime();
  const tab = new Subscriber("tab", await app.connect());
  const focused = () => tab.model(dialogsView("test"))?.focus?.id;
  const { surfaceId: read } = await run(NewSession, { title: "Roof" });
  await tab.until(() => focused() === read);
  // the layout of another page: by no page's call
  const { surfaceId } = await run(StartChat);
  await run(LastChat);
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(focused()).toBe(read);
  // asked for on a page, it comes to the front there
  const { surfaceId: list } = await run(ShowSessions);
  await tab.until(() => tab.model(list)?.sessions?.length === 2);
  await tab.act(list, "open", { id: tab.model(list).sessions.find((s: Json) => s.fresh).id });
  await tab.until(() => focused() === surfaceId);
  app.sleep();
});

test("New Chat leaves a chat whose first answer runs or failed; the list has it", async () => {
  let fail = (_: Error) => {};
  // the harness stand-in: a turn that lasts until the test ends it
  const harness = defineFragment({
    id: "system.agents",
    contributes: [
      provide(Agents, {
        level: "workspace",
        create: () =>
          ({
            status: async () => ({ available: true, configured: true }),
            send: () => new Promise((_, no) => (fail = no)),
          }) as never,
      }),
    ],
  });
  const { app, run } = await chatRuntime(harness as never);
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId: list } = await run(ShowSessions);
  const listed = () => tab.model(list)?.sessions ?? [];
  const { surfaceId } = await run(StartChat);
  await tab.until(() => tab.model(surfaceId)?.labels && listed()[0]?.fresh);
  const turn = tab.act(surfaceId, "send", { text: "plan the trip" });
  // while it runs
  await tab.until(() => tab.model(surfaceId).busy && listed()[0]?.title === "plan the trip");
  expect(listed()[0].fresh).toBeUndefined();
  const { surfaceId: second } = await run(StartChat);
  expect(second).not.toBe(surfaceId);
  fail(new Error("no answer"));
  await turn;
  expect(tab.model(surfaceId).unsent).toMatchObject([{ text: "plan the trip" }]);
  expect((await run(StartChat)).surfaceId).toBe(second);
  app.sleep();
});

test("a new chat is asked at once: it answers in its view while the command is done", async () => {
  const turns: { said: string; plan?: boolean; end(events: SessionEvent[]): void }[] = [];
  const ends: ((e: Error) => void)[] = [];
  const harness = defineFragment({
    id: "system.agents",
    contributes: [
      provide(Agents, {
        level: "workspace",
        create: () =>
          ({
            status: async () => ({ available: true, configured: true }),
            send: (_: unknown, said: string, progress?: (events: SessionEvent[]) => void) =>
              new Promise<SessionEvent[]>((end, no) => {
                turns.push({ said, end });
                ends.push(no);
                progress?.([{ role: "agent", text: "Work", at: 1 }]);
              }),
          }) as never,
      }),
    ],
  });
  const { app, run } = await chatRuntime(harness as never);
  const tab = new Subscriber("tab", await app.connect());
  await expect(run(AskNew, { text: " " })).rejects.toMatchObject({ status: 400 });
  // answered while the turn runs
  const { id, surfaceId } = await run(AskNew, { text: "A list of errands" });
  await tab.until(() => tab.model(surfaceId)?.busy && tab.model(surfaceId).current?.length);
  expect(tab.model(surfaceId)).toMatchObject({
    title: "A list of errands",
    current: [{ role: "agent", text: "Work" }],
  });
  expect(turns.map((t) => t.said)).toEqual(["A list of errands"]);
  turns[0]?.end([
    { role: "user", text: "A list of errands", at: 1 },
    { role: "agent", text: "Done", at: 2 },
  ]);
  await tab.until(() => tab.model(surfaceId).busy === false);
  expect(tab.model(surfaceId).current).toBeFalsy();
  await tab.until(() => tab.model(surfaceId).events.length === 2);
  expect((await run(SessionHistory, { id })).events).toHaveLength(2);
  // one that fails is kept there, to be sent again
  const other = (await run(AskNew, { text: "Another", mode: "plan" })).surfaceId;
  await tab.until(() => tab.model(other)?.busy);
  expect(tab.model(other).mode).toBe("plan");
  ends[1]?.(new Error("no answer"));
  await tab.until(() => tab.model(other).unsent.length && !tab.model(other).busy);
  expect(tab.model(other)).toMatchObject({
    busy: false,
    unsent: [{ text: "Another", mode: "plan" }],
  });
  app.sleep();
});

/** Answers the question on `user`'s page, once it is there: `title` is its title. */
async function answer(tab: Subscriber, user: string, title: string, choice = "yes") {
  const box = dialogsView(user);
  // biome-ignore lint/suspicious/noExplicitAny: a view's data
  const dialog = (): any => tab.model(box)?.dialog;
  await tab.until(() => dialog()?.title === title);
  await tab.act(box, "answer", { id: dialog().id, choice, values: {} });
}

test("sessions are renamed and deleted; the commands are not agents' tools", async () => {
  const { app, run } = await chatRuntime();
  const { id } = await run(NewSession);
  await run(RenameSession, { id, title: "Plans" });
  expect((await run(ListSessions)).sessions[0]).toMatchObject({ id, title: "Plans" });
  await expect(run(RenameSession, { id, title: " " })).rejects.toMatchObject({ code: "no-title" });
  await run(DeleteSession, { id, confirm: false });
  expect((await run(ListSessions)).sessions).toEqual([]);
  await expect(run(SessionHistory, { id })).rejects.toMatchObject({ code: "not-found" });
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools.filter((t) => t.startsWith("org_statewalker_chat"))).toEqual([]);
});

test("a deleted chat comes back by its notice's Undo, with what was said; to its member alone", async () => {
  const { app, run } = await chatRuntime(
    agents,
    defineFragment({
      id: "test.said",
      contributes: [
        command(Said, async (ctx, { id, text }) => {
          const { user = "" } = ctx.runtime.principal();
          await ctx
            .get(Chats)
            .append(user, `${id}`, [{ role: "user", text: `${text}`, at: 1 }], `${text}`, 1);
          return {};
        }),
      ],
    }),
  );
  await app.call("share", "bob", "editor");
  const tab = new Subscriber("tab", await app.connect());
  await run(ShowWorkbench);
  const { id } = await run(NewSession);
  await run(Said, { id, text: "plan the trip" });
  const kept = (await run(ListSessions)).sessions;
  await run(DeleteSession, { id, confirm: false });
  expect((await run(ListSessions)).sessions).toEqual([]);
  const notice = () => tab.model(dialogsView("test"))?.notifications?.[0] as Json;
  await tab.until(() => notice());
  expect(notice().message).toBe("Chat deleted: plan the trip");
  const [{ label, command: undo, args }] = notice().actions;
  expect([label, undo]).toEqual(["Undo", RestoreSession.id]);
  await expect(app.runAs("bob", RestoreSession, args)).rejects.toMatchObject({ code: "not-found" });
  await tab.act(dialogsView("test"), "run", { command: undo, args });
  await expect.poll(async () => (await run(ListSessions)).sessions).toEqual(kept);
  expect((await run(SessionHistory, { id })).events).toMatchObject([{ text: "plan the trip" }]);
  // once
  await expect(run(RestoreSession, { id })).rejects.toMatchObject({ code: "not-found" });
});

test("the chats are found with everything else, each with what opens it; each member's own", async () => {
  const { app, run } = await chatRuntime();
  await app.call("share", "bob", "editor");
  const { id } = await run(NewSession, { title: "Réunion Dupont" });
  const found = [
    {
      title: "Réunion Dupont",
      kind: "Chat",
      icon: "messages-square",
      command: OpenSession.id,
      args: { id },
    },
  ];
  expect(await run(FindThings, { query: "reunion" })).toEqual({ found });
  expect(await app.runAs("bob", FindThings, { query: "reunion" })).toEqual({ found: [] });
  const without = ["org.statewalker.chat/chats"];
  expect(await run(FindThings, { query: "reunion", without })).toEqual({ found: [] });
});

test("the sessions view lists the sessions; a session's view shows why a turn cannot run", async () => {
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
  // and it says so before anything is sent
  await tab.until(() => tab.model(surfaceId).silent?.why);
  expect(tab.model(surfaceId).silent).toEqual({
    why: "No model answers here: this server does not run agents.",
  });
  await tab.act(surfaceId, "send", { text: "hello" });
  await tab.until(() => /unavailable/.test(String(tab.model(surfaceId)?.status ?? "")));
  expect(tab.model(surfaceId).busy).toBe(false);
  expect(tab.model(surfaceId).events).toEqual([]);
  // what was said is kept, sent again or removed
  const unsent = () => tab.model(surfaceId).unsent as { id: string; text: string }[];
  const said = () => unsent().map((m) => m.text);
  expect(said()).toEqual(["hello"]);
  const [first] = unsent();
  await tab.act(surfaceId, "send", { text: "other" });
  await tab.until(() => unsent().length === 2);
  await tab.act(surfaceId, "send", { text: "hello", retry: first?.id });
  await tab.until(() => said()[0] === "other" && unsent().length === 2);
  expect(said()).toEqual(["other", "hello"]);
  // sent again or removed already (a second click, another tab): nothing happens to the others
  await tab.act(surfaceId, "send", { text: "hello", retry: first?.id });
  await tab.act(surfaceId, "forget", { id: first?.id });
  const [other, hello] = unsent();
  await tab.act(surfaceId, "forget", { id: other?.id });
  await tab.act(surfaceId, "forget", { id: other?.id });
  await tab.until(() => unsent().length < 2);
  expect(said()).toEqual(["hello"]);
  await tab.act(surfaceId, "forget", { id: hello?.id });
  await tab.until(() => unsent().length === 0);
  expect(tab.model(surfaceId).status).toBe("");
  // nothing runs: a stop says so
  expect(await run(StopSession, { id })).toEqual({ stopped: false });
  // deleting closes its view
  await run(ShowWorkbench);
  const kept = tab.act(list, "delete", { id });
  await answer(tab, "test", "Delete “hello”?", "cancel");
  await kept;
  expect((await run(ListSessions)).sessions).toHaveLength(1);
  const gone = tab.act(list, "delete", { id });
  await answer(tab, "test", "Delete “hello”?");
  await gone;
  await tab.until(() => tab.model(list).sessions.length === 0);
  expect(await app.run("org.statewalker.chat/list")).toEqual({ sessions: [] });
  app.sleep();
});

test("opening a session's view again brings it to the front, as a file's editor (#347)", async () => {
  const { app, run } = await chatRuntime();
  const tab = new Subscriber("tab", await app.connect());
  const { id } = await run(NewSession);
  const { surfaceId } = await run(OpenSession, { id });
  await tab.until(() => tab.model(dialogsView("test"))?.focus?.id === surfaceId);
  const first = tab.model(dialogsView("test")).focus.n;
  await run(ShowSessions); // another view in front
  await run(OpenSession, { id });
  await tab.until(() => tab.model(dialogsView("test")).focus.n > first);
  expect(tab.model(dialogsView("test")).focus.id).toBe(surfaceId);
});

test("a new session opens with a message written for its user, and nothing sent", async () => {
  const { app, run } = await chatRuntime();
  const tab = new Subscriber("test", await app.connect());
  const { id, surfaceId } = await run(NewSession, { draft: "Correct this:\n- a.ts:3" });
  const kept = viewStateId("test", surfaceId);
  await tab.until(() => tab.model(kept)?.state?.[DRAFT]);
  expect(tab.model(kept).state).toEqual({ [DRAFT]: "Correct this:\n- a.ts:3" });
  expect((await run(SessionHistory, { id })).events).toEqual([]);
  const other = await run(NewSession);
  expect(tab.model(viewStateId("test", other.surfaceId))).toBeUndefined();
});

/** A fragment that suggests these questions. */
const asks = (questions: () => string[]) =>
  defineFragment({
    id: "org.example.asks",
    contributes: [
      provide(Questions, {
        level: "workspace",
        create: () => ({ suggest: async () => questions() }),
      }),
    ],
  });

test("an empty session's view offers the first questions, new ones when opened again", async () => {
  let questions = ["a"];
  const { app, run } = await chatRuntime(
    agents,
    asks(() => questions),
  );
  const tab = new Subscriber("tab", await app.connect());
  const { id, surfaceId } = await run(NewSession);
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(tab.model(surfaceId).questions).toEqual(["a"]);
  questions = ["b", "c"];
  await run(OpenSession, { id });
  await tab.until(() => tab.model(surfaceId).questions.length === 2);
  app.sleep();
});

test("a session opened while its first turn runs comes to the front; with messages it asks nothing", async () => {
  let answer = () => {};
  const said = { role: "user", text: "hello", at: 1 };
  // the harness stand-in: a turn that lasts until the test ends it
  const harness = defineFragment({
    id: "system.agents",
    contributes: [
      provide(Agents, {
        level: "workspace",
        create: () =>
          ({
            status: async () => ({ available: true, configured: true }),
            send: () => new Promise((r) => (answer = () => r([said] as never))),
          }) as never,
      }),
    ],
  });
  let asked = 0;
  const { app, run } = await chatRuntime(
    harness as never,
    asks(() => [`question ${++asked}`]),
  );
  const tab = new Subscriber("tab", await app.connect());
  const { id, surfaceId } = await run(NewSession);
  await tab.until(() => tab.model(surfaceId)?.labels);
  const turn = tab.act(surfaceId, "send", { text: "hello" });
  await tab.until(() => tab.model(surfaceId).busy);
  await run(ShowSessions);
  const focused = () => tab.model(dialogsView("test"))?.focus;
  const front = focused()?.n ?? 0;
  await run(OpenSession, { id }); // answers though the turn has not ended
  await tab.until(() => focused()?.n > front);
  expect(focused().id).toBe(surfaceId);
  expect(tab.model(surfaceId).busy).toBe(true);
  answer();
  await turn;
  await tab.until(() => tab.model(surfaceId).events.length === 1);
  const before = asked;
  await run(OpenSession, { id });
  expect(asked).toBe(before);
  app.sleep();
});

test("what a tool answered is shown in the session's view, by its command's drawing or as a table", async () => {
  const at = 1;
  const tool = (id: string, command: string, args: object, result: unknown, ok = true) => [
    { role: "tool", text: `${command} ${JSON.stringify(args)}`, at, tool: { id, name: command } },
    {
      role: "tool",
      text: `${ok ? "answered" : "failed"}: ${JSON.stringify(result)}`,
      at,
      tool: { id, ok },
    },
  ];
  const said = { role: "user", text: "hello", at };
  const turn = [
    said,
    ...tool("a", "org_example_finds_find", { q: "roof" }, { found: ["x"] }),
    ...tool("b", "org_example_finds_find", { q: "bad" }, { other: 1 }),
    ...tool("c", "org_example_finds_find", { q: "no" }, "refused", false),
    ...tool("d", "read", { path: "/a" }, "text"),
  ];
  const harness = defineFragment({
    id: "system.agents",
    contributes: [
      provide(Agents, {
        level: "workspace",
        create: () =>
          ({
            status: async () => ({ available: true, configured: true }),
            send: async () => turn,
          }) as never,
      }),
    ],
  });
  let ran = 0;
  const Find = commandToken("org.example.finds/find", {
    title: "Find",
    access: "read",
    expose: ["agent"],
    input: s.object({ q: s.string() }),
    output: s.object({ found: s.array(s.string()) }),
  });
  const finds = defineFragment({
    id: "org.example.finds",
    contributes: [
      command(Find, async () => {
        ran++;
        return { found: [] };
      }),
    ],
  });
  const { app } = await chatRuntime(harness as never, finds as never);
  await app.call("share", "bob", "editor");
  const run = (user: string, command: { id: string }, args: object = {}) =>
    app.runAs(user, command, args) as Promise<Json>;
  const { id, surfaceId } = await run("test", NewSession);
  const { events } = await run("test", SendMessage, { id, text: "hello" });
  expect(events[1].tool).toEqual({
    id: "a",
    name: "org_example_finds_find",
    command: Find.id,
    title: "Find",
  });
  const tab = new Subscriber("tab", await app.connect());
  await tab.until(() => tab.model(surfaceId)?.events?.length === turn.length);
  const show = (call: string, user = "test") =>
    run(user, ShowAnswer, { view: surfaceId, call: `call:1:${call}` });
  expect(await show("a")).toEqual({ shown: true });
  const shown = () => tab.surfaces().filter((s) => s.startsWith("slot:"));
  await tab.until(() => tab.model(shown()[0] ?? "")?.result);
  expect(tab.model(shown()[0] ?? "")).toMatchObject({
    result: { found: ["x"] },
    surface: { in: { view: surfaceId, slot: "call:1:a" } },
  });
  // the command did not run again
  expect(ran).toBe(0);
  // not its command's shape, failed, no command, unknown: its text is all there is
  for (const call of ["b", "c", "d", "z"]) expect(await show(call)).toEqual({ shown: false });
  // nor does another member show anything there
  expect(await show("a", "bob")).toEqual({ shown: false });
  expect(shown()).toHaveLength(1);
  app.sleep();
});

test("a member finds their own sessions by a part of the title, from the view too", async () => {
  const { app, run } = await chatRuntime();
  const { id } = await run(NewSession, { title: "Réunion Dupont" });
  await run(NewSession, { title: "Trips" });
  expect(await run(FindSessions, { query: "reunion" })).toEqual({ found: [{ id }] });
  const tab = new Subscriber("tab", await app.connect());
  const list = (await run(ShowSessions)).surfaceId;
  await tab.until(() => tab.model(list)?.sessions);
  await tab.act(list, "find", { query: "DUPONT" });
  const found = () => tab.model(list)?.found as Json;
  await tab.until(() => found()?.query === "DUPONT");
  expect(found()).toEqual({ query: "DUPONT", sessions: [{ id }] });
});

test("each member has their own sessions: another member neither lists nor reads nor changes them", async () => {
  const { app } = await chatRuntime();
  await app.call("share", "bob", "editor");
  const run = (user: string, command: { id: string }, args: object = {}) =>
    app.runAs(user, command, args);
  const alice = "test";
  const bob = "bob";
  const { id } = await run(alice, NewSession, { title: "my secret plans" });
  expect((await run(alice, ListSessions)).sessions.map((s: Json) => s.title)).toEqual([
    "my secret plans",
  ]);
  // bob sees none of them, and cannot reach one by its id
  expect((await run(bob, ListSessions)).sessions).toEqual([]);
  await expect(run(bob, SessionHistory, { id })).rejects.toMatchObject({ code: "not-found" });
  await expect(run(bob, RenameSession, { id, title: "Mine" })).rejects.toMatchObject({
    code: "not-found",
  });
  await expect(run(bob, DeleteSession, { id, confirm: false })).rejects.toMatchObject({
    code: "not-found",
  });
  await expect(run(bob, SendMessage, { id, text: "hi" })).rejects.toMatchObject({
    code: "not-found",
  });
  // his own are his
  const his = await run(bob, NewSession, { title: "Bob's" });
  expect((await run(bob, ListSessions)).sessions.map((s: Json) => s.id)).toEqual([his.id]);
});

test("a message can name the files the member's agent may read, by their names", async () => {
  const app = await testApplication([l10n, workbench, files, agents, assistant, chat], {
    owner: "alice",
  });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  for (const path of ["Clients/Dupont offer.md", "Clients/secret/Dupont margin.md", "plan.md"])
    await run(WriteFile, { uri: `resource://notes/${path}`, text: "x" });
  const names = async (query: string) =>
    (await run(FindFiles, { query })).files.map((f: { path: string }) => f.path);
  expect(await names("dupont")).toEqual([
    "/notes/Clients/Dupont offer.md",
    "/notes/Clients/secret/Dupont margin.md",
  ]);
  expect((await run(FindFiles, { query: "cli" })).files).toEqual([
    { path: "/notes/Clients", folder: true },
  ]);
  // hidden from agents: not offered, though the member reads it
  await app.call("setRules", [
    { path: "resource://notes/Clients/secret", mode: "hidden", agent: true },
  ]);
  expect(await names("dupont")).toEqual(["/notes/Clients/Dupont offer.md"]);
  // files dragged into a message: named as the agent's tools take them, but the hidden and the gone
  expect(
    await run(NameFiles, {
      uris: [
        "resource://notes/Clients",
        "resource://notes/Clients/Dupont%20offer.md",
        "resource://notes/Clients/secret/Dupont%20margin.md",
        "resource://notes/gone.md",
        "nothing",
      ],
    }),
  ).toEqual({
    files: [{ path: "/notes/Clients", folder: true }, { path: "/notes/Clients/Dupont offer.md" }],
  });
  // asked about from the explorer: the conversation its page shows, titled by the file
  const { surfaceId } = await run(AskAbout, { uri: "resource://notes/Clients/Dupont%20offer.md" });
  const inPage = await run(PageChat, { about: "resource://notes/Clients/Dupont%20offer.md" });
  expect(inPage.surfaceId).toBe(surfaceId);
  await expect(run(AskAbout, { uri: "resource://notes" })).rejects.toThrow("Name a file");
  // where no files are, none
  const bare = await chatRuntime();
  expect(await bare.run(FindFiles, { query: "" })).toEqual({ files: [] });
});

/** The notes project with a page, on a harness whose turns answer `answers` one after another. */
async function pageRuntime(
  text: string,
  answers: (() => string)[] = [],
  works: (host: Json, turn: number) => Promise<object | undefined> = async () => undefined,
) {
  const turns: { text: string; thread?: string; told?: string; within: string[] }[] = [];
  const harness = defineFragment({
    id: "system.agents",
    contributes: [
      provide(Agents, {
        level: "workspace",
        create: () =>
          ({
            status: async () => ({ available: true, configured: true }),
            clear: async () => undefined,
            send: async (member: Json, said: string, __: Json, host: Json, thread?: string) => {
              const within = agentOf(member.agent ?? "").within.flatMap((files) => [...files]);
              turns.push({ text: said, thread, told: await host.instructions(), within });
              const answer = answers[turns.length - 1]?.() ?? "yes";
              const at = turns.length;
              const began = await works(host, at);
              return [
                { role: "user", text: said, at, ...began },
                { role: "agent", text: answer, at },
              ];
            },
          }) as never,
      }),
    ],
  });
  const markdown = withServer(markdownRuntime, markdownServer);
  const build = withServer(buildRuntime, buildServer);
  const app = await testApplication(
    [l10n, workbench, files, markdown, build, collections, harness, assistant, chat] as never,
    { owner: "alice" },
  );
  await app.call("share", "bob", "write");
  const uri = "resource://notes/Lamp room.md";
  const run = (user: string, token: { id: string }, args: object = {}) =>
    app.runAs(user, token, args) as Promise<Json>;
  await run("alice", WriteFile, { uri, text });
  const { surfaceId: page } = await run("alice", OpenResource, { uri });
  const tab = new Subscriber("tab", await app.connect());
  await tab.until(() => tab.model(page)?.surface);
  /** The chats in the page, of whom. */
  const chats = () => tab.surfaces().filter((s) => /^slot:.*:chat-session-about-/.test(s));
  return { app, run, page, tab, uri, turns, chats };
}

const BLOCK = "# Lamp\n\n```view\ncommand: org.statewalker.chat/page\n```\n";

test("a page holds a chat about itself, each reader's own, kept from its first message on", async () => {
  const { app, run, page, tab, uri, turns, chats } = await pageRuntime(BLOCK);
  const { slotsIn } = await import("@statewalker/system.files/embedded-calls");
  const [slot] = Object.keys(slotsIn(BLOCK, uri));
  await tab.act(dialogsView("alice"), "fill", { view: page, slot });
  await tab.until(() => tab.model(chats()[0] ?? "")?.labels);
  const [own] = chats() as [string];
  expect(tab.model(own)).toMatchObject({ about: uri, session: "", events: [] });
  // shown, it keeps nothing
  expect((await run("alice", ListSessions)).sessions).toEqual([]);
  await tab.act(own, "send", { text: "  " });
  expect((await run("alice", ListSessions)).sessions).toEqual([]);
  await tab.act(own, "send", { text: "what is it?" });
  await tab.until(() => tab.model(own)?.events.length === 2);
  await tab.act(own, "send", { text: "and why?" });
  await tab.until(() => tab.model(own)?.events.length === 4);
  const { sessions } = await run("alice", ListSessions);
  expect(sessions).toMatchObject([{ title: "what is it?", about: uri }]);
  // the agent is told which page it is in, as its tools name it
  expect(turns.map((t) => t.thread)).toEqual(
    Array(2).fill(`org.statewalker.chat/${sessions[0].id}`),
  );
  expect(turns[0]?.told).toContain('"/notes/Lamp room.md"');
  // deleted from the list, the page's chat starts over
  await run("alice", DeleteSession, { id: sessions[0].id, confirm: false });
  await tab.until(() => tab.model(own)?.events.length === 0);
  await tab.act(own, "send", { text: "again" });
  await tab.until(() => tab.model(own)?.events.length === 2);
  app.sleep();
});

test("a page's chat that was deleted leaves nothing unanswered in the page", async () => {
  const { run, page, tab, uri, chats } = await pageRuntime(BLOCK, [
    () => "yes",
    () => {
      throw new Error("no answer");
    },
  ]);
  const { slotsIn } = await import("@statewalker/system.files/embedded-calls");
  const [slot] = Object.keys(slotsIn(BLOCK, uri));
  await tab.act(dialogsView("alice"), "fill", { view: page, slot });
  await tab.until(() => tab.model(chats()[0] ?? "")?.labels);
  const [own] = chats() as [string];
  await tab.act(own, "send", { text: "one" });
  await tab.act(own, "send", { text: "two" });
  await tab.until(() => tab.model(own)?.unsent.length === 1);
  const [{ id }] = (await run("alice", ListSessions)).sessions;
  await run("alice", DeleteSession, { id, confirm: false });
  await tab.until(() => tab.model(own)?.unsent.length === 0);
  expect(tab.model(own)).toMatchObject({ status: "", events: [], session: "" });
});

test("two readers of a page have two chats: neither sees nor finds the other's", async () => {
  const { app, run, uri } = await pageRuntime("# Lamp");
  const alice = (await run("alice", PageChat, { about: uri })).surfaceId;
  const bob = (await run("bob", PageChat, { about: uri })).surfaceId;
  expect(alice).not.toBe(bob);
  const { id } = await run("alice", NewSession);
  await run("alice", SendMessage, { id, text: "hi" });
  // a session that is about no page tells the agent of none
  const { turns, run: runs } = await pageRuntime("# Lamp");
  const other = await runs("alice", NewSession);
  await runs("alice", SendMessage, { id: other.id, text: "hi" });
  expect(turns[0]?.told ?? "").not.toContain("inside a page");
  app.sleep();
});

test("a chat that names no page says so; under every page's editor when the setting says so", async () => {
  const { run, page, tab, uri, chats } = await pageRuntime("# Lamp");
  await expect(run("alice", PageChat)).rejects.toMatchObject({ code: "no-page" });
  await expect(run("alice", PageChat, { about: "https://a.b" })).rejects.toMatchObject({
    code: "no-page",
  });
  const filled = () => tab.model(page)?.surface?.filled ?? [];
  expect(filled()).toEqual([]);
  await run("alice", SetSetting, {
    key: "org.statewalker.chat/under-pages",
    value: true,
    scope: "workspace",
  });
  await tab.until(() => filled().length === 1);
  expect(filled()[0]).toMatchObject({ slot: BELOW_FILE, call: { args: { about: uri } } });
  await tab.act(dialogsView("alice"), "fill", { view: page, slot: filled()[0].name });
  await tab.until(() => chats().length === 1);
});

test("a page's chat whose answer shows the page: a line the second time", async () => {
  const { page, tab, uri, chats } = await pageRuntime(BLOCK, [
    () => `Here:\n\n\`\`\`view\ncommand: system.files/show-file\nargs: { uri: "${uri}" }\n\`\`\``,
  ]);
  const { slotsIn } = await import("@statewalker/system.files/embedded-calls");
  const fill = async (view: string, text: string, from?: string) => {
    for (const slot of Object.keys(slotsIn(text, from)))
      await tab.act(dialogsView("alice"), "fill", { view, slot });
  };
  await fill(page, BLOCK, uri);
  await tab.until(() => tab.model(chats()[0] ?? "")?.labels);
  const [own] = chats() as [string];
  await tab.act(own, "send", { text: "show it" });
  await tab.until(() => tab.model(own)?.events.length === 2);
  await fill(own, tab.model(own)?.events[1].text);
  const inside = () => tab.surfaces().filter((s) => tab.model(s)?.surface?.in?.view === own);
  await tab.until(() => inside().length === 1);
  expect(tab.model(inside()[0] as string).why).toBe("repeated");
});

/** What keeps an agent from the files that say what it is held to. */
const NO_COLLECTIONS = "!**/*.collection.json";

test("a chat rests on a collection, without the documents left out: its turns are held to them", async () => {
  const { app, run, turns } = await pageRuntime("The lamp.\n");
  const write = (path: string) =>
    run("alice", WriteFile, { uri: `resource://notes/${path}`, text: "x" });
  for (const path of ["papers/a.md", "papers/b.md", "other/a.md"]) await write(path);
  const { uri: collection } = await run("alice", MakeCollection, {
    title: "Papers",
    files: ["notes/papers"],
  });
  expect(collection.endsWith(NO_COLLECTIONS.slice("!**/*".length))).toBe(true);
  const { id, surfaceId } = await run("alice", NewSession, { collection });
  const tab = new Subscriber("tab2", await app.connect());
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(tab.model(surfaceId)).toMatchObject({
    choosing: true,
    rests: { collection, title: "Papers", without: [] },
  });
  // chosen for these documents: no chat nobody used yet
  expect(tab.model(surfaceId).fresh).toBe(false);
  expect((await run("alice", StartChat)).surfaceId).not.toBe(surfaceId);
  await run("alice", SendMessage, { id, text: "one" });
  expect(turns.at(-1)).toMatchObject({ text: "one", within: ["notes/papers", NO_COLLECTIONS] });
  expect(turns.at(-1)?.told).toContain('collection of documents the user chose, "Papers"');
  // what it takes is read at each turn; one of its documents is left out
  await run("alice", ChangeCollection, { collection, add: ["notes/more"] });
  const without = ["notes/papers/b.md"];
  expect((await run("alice", RestOn, { id, collection, without })).rests.without).toEqual(without);
  await tab.until(() => tab.model(surfaceId).rests.without.length === 1);
  await run("alice", SendMessage, { id, text: "two" });
  expect(turns.at(-1)?.within).toEqual([
    "notes/papers",
    "notes/more",
    "!notes/papers/b.md",
    NO_COLLECTIONS,
  ]);
  // the files a message can name are those
  const named = async (args: object) =>
    (await run("alice", FindFiles, { query: ".md", ...args })).files.map((f: Json) => f.path);
  expect(await named({ id })).toEqual(["/notes/papers/a.md"]);
  expect(await named({})).toContain("/notes/other/a.md");
  // every document again
  expect(await run("alice", RestOn, { id })).not.toHaveProperty("rests");
  await run("alice", SendMessage, { id, text: "three" });
  expect(turns.at(-1)).toMatchObject({ within: [] });
  expect(turns.at(-1)?.told ?? "").not.toContain("collection of documents");

  // a collection that is gone: nothing is sent, rather than asked of every document
  await run("alice", RestOn, { id, collection });
  const sent = turns.length;
  await run("alice", WriteFile, { uri: collection, text: "{" });
  await expect(run("alice", SendMessage, { id, text: "four" })).rejects.toMatchObject({
    code: "no-collection",
  });
  expect(turns).toHaveLength(sent);
  expect(await named({ id })).toEqual([]);
  await expect(run("alice", NewSession, { collection })).rejects.toMatchObject({
    code: "no-collection",
  });
  // another member's chat is not theirs to change
  await expect(run("bob", RestOn, { id })).rejects.toMatchObject({ code: "not-found" });
}, 60_000);

const overviewOf = (questions: string[]) =>
  defineFragment({
    id: "org.statewalker.summaries",
    contributes: [
      command(
        commandToken("org.statewalker.summaries/overview", {
          title: "Overview",
          access: "read",
          input: { uri: s.string(), limit: s.integer() },
          output: s.unknown(),
        }),
        async () => ({ state: "ready", entries: [], questions }),
      ),
    ],
  });

test("a chat that leaves out a part of a project reads none of what is built from all of it", async () => {
  const { run, turns } = await pageRuntime("The lamp.\n");
  const write = (path: string, text = "x") =>
    run("alice", WriteFile, { uri: `resource://notes/${path}`, text });
  await write("roof/.project/manifest.json", JSON.stringify({ name: "roof", output: "out" }));
  for (const path of ["roof/a.md", "roof/b.md", "roof/out/b.html"]) await write(path);
  const heldTo = async (files: string[], without: string[] = []) => {
    const { uri: collection } = await run("alice", MakeCollection, {
      title: `Roof ${turns.length}`,
      files,
    });
    const { id } = await run("alice", NewSession, { collection });
    await run("alice", RestOn, { id, collection, without });
    await run("alice", SendMessage, { id, text: "one" });
    return turns.at(-1)?.within;
  };
  const left = ["notes/roof/b.md"];
  const LEFT = "!notes/roof/b.md";
  const SETTINGS = "!notes/roof/.project";
  expect(await heldTo(["notes/roof"], left)).toEqual([
    "notes/roof",
    LEFT,
    SETTINGS,
    "!notes/roof/out",
    NO_COLLECTIONS,
  ]);
  // beside all the rest, a file of the output does not open the others; alone, it is read
  expect(await heldTo(["notes/roof", "notes/roof/out/b.html"], left)).toContain("!notes/roof/out");
  expect(await heldTo(["notes/roof/a.md", "notes/roof/out/b.html"])).toEqual([
    "notes/roof/a.md",
    "notes/roof/out/b.html",
    NO_COLLECTIONS,
  ]);
  // all of the project; documents of it that hold no output; the output chosen by its name
  expect(await heldTo(["notes/roof"])).toEqual(["notes/roof", NO_COLLECTIONS]);
  expect(await heldTo(["notes/roof/a.md"])).toEqual(["notes/roof/a.md", NO_COLLECTIONS]);
  expect(await heldTo(["notes/roof", "notes/roof/out"], left)).toEqual([
    "notes/roof",
    "notes/roof/out",
    LEFT,
    SETTINGS,
    NO_COLLECTIONS,
  ]);
}, 60_000);

test("an empty chat on a collection offers the first questions of its documents", async () => {
  const { app, run } = await chatRuntime(
    agents,
    asks(() => ["of all"]),
    files,
    collections,
    overviewOf(["of these"]),
  );
  await run(WriteFile, { uri: "resource://notes/papers/a.md", text: "x" });
  const { uri: collection } = await run(MakeCollection, {
    title: "Papers",
    files: ["notes/papers"],
  });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(NewSession, { collection });
  await tab.until(() => tab.model(surfaceId)?.questions?.[0] === "of these");
  // one that chooses the collection later, or lets it go
  const other = await run(NewSession);
  await tab.until(() => tab.model(other.surfaceId)?.questions?.[0] === "of all");
  await run(RestOn, { id: other.id, collection });
  await tab.until(() => tab.model(other.surfaceId).questions[0] === "of these");
  await run(RestOn, { id: other.id });
  await tab.until(() => tab.model(other.surfaceId).questions[0] === "of all");
  app.sleep();
});

test("an answer made from a document hidden from others is kept where they do not read it, or not at all", async () => {
  const secret = "resource://notes/private/a (1).md";
  const { app, run } = await pageRuntime("The lamp.\n", [
    () => `It says so: [a](<${secret}#p1>).`,
    () => "yes",
  ]);
  await run("alice", WriteFile, { uri: secret, text: "x" });
  await app.call("setRules", [{ path: "resource://notes/private", mode: "hidden", user: "bob" }]);
  const { uri: collection } = await run("alice", MakeCollection, {
    title: "All",
    files: ["notes/private", "notes/Lamp room.md"],
  });
  const keep = async (id: string) => run("alice", KeepAnswer, { id, event: 1 });
  // named by the answer; one of the collection; that one left out
  const plain = await run("alice", NewSession);
  await run("alice", SendMessage, { id: plain.id, text: "One?" });
  await expect(keep(plain.id)).rejects.toMatchObject({ code: "not-for-all" });
  const { id } = await run("alice", NewSession, { collection });
  await run("alice", SendMessage, { id, text: "Two?" });
  await expect(keep(id)).rejects.toMatchObject({ code: "not-for-all" });
  await run("alice", RestOn, { id, collection, without: ["notes/private/a (1).md"] });
  expect(await keep(id)).toEqual({ uri: "resource://notes/answers/two.md" });
}, 60_000);

test("an answer knows what every turn before it opened by path, since the agent began anew", async () => {
  // the agent's files as the harness has them, each storage a folder
  const base = new MemFilesApi();
  const secret = "/notes/private/b #1.md";
  await writeText(base, secret, "x");
  await writeText(base, "/notes/open.md", "x");
  const { app, run } = await pageRuntime("x", [], async (host, turn) => {
    const own: FilesApi = await host.files(base);
    if (turn === 1) {
      await readText(own, "/notes/open.md");
      expect(await own.stats(secret)).toBeTruthy(); // a look at its size is no reading
      await readText(own, "/notes/private/gone.md").catch(() => ""); // nor one that is not there
    }
    if (turn === 2) await readText(own, secret);
    if (turn === 4) return { anew: true };
    if (turn === 5) {
      // a copy is read where anybody may
      await own.copy("/notes/private", "/notes/copied");
      await readText(own, "/notes/copied/b #1.md");
    }
    return undefined;
  });
  await run("alice", WriteFile, { uri: "resource://notes/private/b %231.md", text: "x" });
  await app.call("setRules", [{ path: "resource://notes/private", mode: "hidden", user: "bob" }]);
  const { id, surfaceId } = await run("alice", NewSession);
  const say = async (text: string) => run("alice", SendMessage, { id, text });
  const keep = (event: number) => run("alice", KeepAnswer, { id, event });
  await say("One");
  const { events } = await run("alice", SessionHistory, { id });
  expect(events[1].read).toEqual(["resource://notes/open.md"]);
  await say("Two");
  await say("Three");
  await say("Four");
  await say("Five");
  expect(await keep(1)).toEqual({ uri: "resource://notes/answers/one.md" });
  for (const event of [3, 5, 9])
    await expect(keep(event)).rejects.toMatchObject({ code: "not-for-all" });
  expect(await keep(7)).toEqual({ uri: "resource://notes/answers/four.md" });
  // the page is not sent them
  const tab = new Subscriber("tab", await app.connect());
  await tab.until(() => tab.model(surfaceId)?.events?.length === 10);
  expect(JSON.stringify(tab.model(surfaceId).events)).not.toContain("private");
}, 60_000);

test("what a turn that failed had opened is known from the next one", async () => {
  const base = new MemFilesApi();
  await writeText(base, "/notes/private/a.md", "x");
  const { app, run } = await pageRuntime("x", [], async (host, turn) => {
    if (turn > 1) return undefined;
    await readText(await host.files(base), "/notes/private/a.md");
    throw new Error("the model is down");
  });
  await app.call("setRules", [{ path: "resource://notes/private", mode: "hidden", user: "bob" }]);
  const { id } = await run("alice", NewSession);
  await expect(run("alice", SendMessage, { id, text: "One" })).rejects.toThrow();
  await run("alice", SendMessage, { id, text: "Two" });
  const { events } = await run("alice", SessionHistory, { id });
  await expect(run("alice", KeepAnswer, { id, event: events.length - 1 })).rejects.toMatchObject({
    code: "not-for-all",
  });
}, 60_000);

test("files too many to name are those of their storage; dropped events leave what they knew", async () => {
  const many = Array.from({ length: 150 }, (_, i) => `/notes/many/${i}.md`);
  const base = new MemFilesApi();
  for (const path of many) await writeText(base, path, "x");
  const { app, run } = await pageRuntime("x", [], async (host, turn) => {
    const own = await host.files(base);
    if (turn === 1) for (const path of many) await readText(own, path);
    return undefined;
  });
  await run("alice", WriteFile, { uri: "resource://notes/many/7.md", text: "x" });
  const { id } = await run("alice", NewSession);
  await run("alice", SendMessage, { id, text: "One" });
  const { events } = await run("alice", SessionHistory, { id });
  expect(events[1].read).toEqual(["resource://notes"]);
  const keep = () => run("alice", KeepAnswer, { id, event: 1 });
  expect(await keep()).toEqual({ uri: "resource://notes/answers/one.md" });
  // one that no agent may open was not among them
  await run("alice", WriteFile, { uri: "resource://notes/.git/HEAD", text: "x" });
  const ours = { path: "resource://**/.git", mode: "hidden", agent: true };
  await app.call("setRules", [ours]);
  expect(await keep()).toEqual({ uri: "resource://notes/answers/one.md" });
  await app.call("setRules", [
    ours,
    { path: "resource://notes/many/7.md", mode: "hidden", user: "bob" },
  ]);
  await expect(keep()).rejects.toMatchObject({ code: "not-for-all" });

  const user = { role: "user" as const, text: "q", at: 1 };
  const says = (text: string, read?: string[]) => ({
    role: "agent" as const,
    text,
    at: 1,
    ...(read ? { read } : {}),
  });
  const said = [user, says("[a](resource://n/a)", ["resource://n/b"]), user, says("yes"), user];
  expect(keptOf(said, 5)).toEqual(said);
  const kept = keptOf(said, 2);
  expect(kept).toEqual([{ ...says("yes"), read: ["resource://n/b", "resource://n/a"] }, user]);
  expect(keptOf([...kept, says("no")], 2)[0]?.read).toEqual(["resource://n/b", "resource://n/a"]);
  // the agent began anew: it knows none of them
  expect(keptOf([...said, { ...user, anew: true }, says("no")], 1)).toEqual([says("no")]);
}, 60_000);

test("an answer is kept as a page beside what the chat rests on, once", async () => {
  const { run } = await pageRuntime("The lamp.\n");
  await run("alice", WriteFile, { uri: "resource://notes/papers/a.md", text: "x" });
  const { uri: collection } = await run("alice", MakeCollection, {
    title: "Papers",
    files: ["notes/papers"],
  });
  const { id } = await run("alice", NewSession, { collection });
  await run("alice", SendMessage, { id, text: "Which lamp?\nThe red one" });
  const { events } = await run("alice", SessionHistory, { id });
  const event = events.findIndex((e: SessionEvent) => e.role === "agent");
  const keep = (who: string, event: number) => run(who, KeepAnswer, { id, event });
  const uri = "resource://notes/answers/which-lamp.md";
  expect(await keep("alice", event)).toEqual({ uri });
  expect(await keep("alice", event)).toEqual({ uri });
  const { text } = await run("alice", ReadFile, { uri });
  expect(text).toMatch(
    /^---\nwritten-by: agent\ndate: [\d-]{10}\n---\n\n# Which lamp\?\n\n> Which/,
  );
  expect(text).toContain(events[event].text);
  // a page a person changed is not written over
  await run("alice", WriteFile, { uri, text: "mine" });
  expect(await keep("alice", event)).toEqual({ uri: uri.replace(".md", "-2.md") });
  expect((await run("alice", ReadFile, { uri })).text).toBe("mine");
  await expect(keep("alice", 0)).rejects.toMatchObject({ code: "no-answer" });
  await expect(keep("alice", 99)).rejects.toMatchObject({ code: "no-answer" });
  await expect(keep("bob", event)).rejects.toMatchObject({ code: "not-found" });
}, 60_000);

test("too many documents left out one by one are refused", async () => {
  const { run } = await pageRuntime("x");
  const { uri: collection } = await run("alice", MakeCollection, {
    title: "Papers",
    files: ["notes/papers"],
  });
  const { id } = await run("alice", NewSession, {});
  const without = Array.from({ length: 200 }, (_, i) => `notes/papers/${i}.md`);
  await expect(run("alice", RestOn, { id, collection, without })).rejects.toMatchObject({
    code: "too-many",
  });
  expect(await run("alice", RestOn, { id, collection, without: without.slice(2) })).toHaveProperty(
    "rests",
  );
}, 60_000);

test("what an answer changed is undone by whichever fragment kept it, and its event says so", async () => {
  const harness = defineFragment({
    id: "system.agents",
    contributes: [
      provide(Agents, {
        level: "workspace",
        create: () =>
          ({
            status: async () => ({ available: true, configured: true }),
            send: async (_: Json, text: string, __: Json, host: Json) => {
              await host.beforeTools();
              return [
                { role: "user", text, at: 1 },
                { role: "agent", text: "Done.", at: 2 },
              ];
            },
          }) as never,
      }),
    ],
  });
  const files = ["resource://notes/a.md"];
  const asked: unknown[] = [];
  const keeper = defineFragment({
    id: "org.example.keeper",
    contributes: [
      provide(AgentRunHooks, {
        level: "workspace",
        create: () => ({
          before: async () => async () => ({ mark: "done", count: 1, files }),
          undo: async ({ caller, ...run }) => {
            expect(caller).toBeTruthy();
            asked.push(run);
            if (!run.over.length) return { since: files };
            return { undone: { mark: "undone", count: 1, files, undone: true as const } };
          },
        }),
      }),
    ],
  });
  const { app, run } = await chatRuntime(harness as never, keeper as never);
  await app.call("share", "bob", "write");
  const { id } = await run(NewSession);
  await run(SendMessage, { id, text: "change it" });
  const last = async () => (await run(SessionHistory, { id })).events.at(-1).changes;
  const by = "org.example.keeper";
  expect(await last()).toEqual({ by, mark: "done", count: 1, files });
  expect(await run(UndoTurn, { id, mark: "done" })).toEqual({ since: files });
  expect(await last()).toMatchObject({ mark: "done" });
  // another member's chat, and changes that are no answer's of this chat
  await expect(app.runAs("bob", UndoTurn, { id, mark: "done" })).rejects.toMatchObject({
    code: "not-found",
  });
  await expect(run(UndoTurn, { id, mark: "other" })).rejects.toMatchObject({ code: "no-changes" });
  expect(await run(UndoTurn, { id, mark: "done", over: files })).toEqual({});
  expect(await last()).toEqual({ by, mark: "undone", count: 1, files, undone: true });
  expect(asked).toEqual([
    { mark: "done", over: [], leave: [] },
    { mark: "done", over: files, leave: [] },
  ]);
  // a second click on the same row undoes nothing more
  await expect(run(UndoTurn, { id, mark: "done" })).rejects.toMatchObject({ code: "no-changes" });
  await expect(run(UndoRun, { by: "org.example.none", mark: "x" })).rejects.toMatchObject({
    code: "unknown-run",
  });
}, 60_000);

test("a chat keeps whether its messages ask for a plan or for the work; one sent for another says so", async () => {
  const turns: { agent: boolean; text: string }[] = [];
  const harness = defineFragment({
    id: "system.agents",
    contributes: [
      provide(Agents, {
        level: "workspace",
        create: () =>
          ({
            status: async () => ({ available: true, configured: true }),
            send: async ({ agent }: Json, text: string) => {
              turns.push({ agent: agentOf(agent ?? "").reads === true, text });
              return [
                { role: "user", text, at: turns.length },
                { role: "agent", text: "1. Write a.md", at: turns.length },
              ];
            },
          }) as never,
      }),
    ],
  });
  const { app, run } = await chatRuntime(harness as never);
  await app.call("share", "bob", "write");
  const { id } = await run(NewSession);
  const send = async (text: string, mode?: string) =>
    (await run(SendMessage, { id, text, ...(mode ? { mode } : {}) })).events.at(-1).plan;
  expect(await send("a page")).toBeUndefined();
  expect(await run(SetMode, { id, mode: "plan" })).toMatchObject({ id, mode: "plan" });
  await app.sleep?.();
  expect(await send("another")).toBe(true);
  expect((await run(SessionHistory, { id })).events.at(-1)).toMatchObject({ plan: true });
  // this message's alone
  expect(await send("do it", "build")).toBeUndefined();
  expect((await run(ListSessions)).sessions[0]).toMatchObject({ mode: "plan" });
  expect(await run(SetMode, { id, mode: "build" })).not.toHaveProperty("mode");
  expect(await send("plan it", "plan")).toBe(true);
  expect(turns.map((t) => t.agent)).toEqual([false, true, false, true]);
  await expect(app.runAs("bob", SetMode, { id, mode: "plan" })).rejects.toMatchObject({
    code: "not-found",
  });
});

test("elements chosen in a preview wait in the message box of the open chat, of a new one when none is open", async () => {
  const { app, run } = await chatRuntime();
  await app.call("share", "bob", "write");
  const element = (name: string) => ({ tag: "button", name, places: [] });
  const first = await run(PointAt, { elements: [element("Add")] });
  expect((await run(ListSessions)).sessions).toHaveLength(1);
  expect(first.surfaceId).toBe(sessionView("test", first.id));
  // two at once both arrive, in the same chat
  const more = await Promise.all(["B", "C"].map((n) => run(PointAt, { elements: [element(n)] })));
  expect(more.map((m) => m.id)).toEqual([first.id, first.id]);
  const tab = new Subscriber("test", await app.connect());
  await run(OpenSession, { id: first.id });
  await tab.until(() => tab.model(first.surfaceId)?.chosen?.length === 3);
  const waiting = () => tab.model(first.surfaceId)?.chosen as { key: string; name: string }[];
  // those two in either order
  expect(
    waiting()
      .map((e) => e.name)
      .sort(),
  ).toEqual(["Add", "B", "C"]);
  // enough is enough
  const many = Array.from({ length: 8 }, (_, i) => element(String(i)));
  await expect(run(PointAt, { elements: many })).rejects.toMatchObject({
    code: "too-many-elements",
  });
  // taken out by their keys, by the chat's own member alone
  const keys = waiting()
    .slice(1)
    .map((e) => e.key);
  const gone = { view: first.surfaceId, keys };
  expect(await app.runAs("bob", LetGo, gone)).toEqual({ left: 0 });
  expect(await run(LetGo, gone)).toEqual({ left: 1 });
  await tab.until(() => waiting().length === 1);
  expect(waiting()[0]?.name).toBe("Add");
});

const Keep = commandToken("test.keeps/keep", {
  title: "Keep",
  input: { thread: s.string(), text: s.string() },
  output: s.unknown(),
});
const keeps = defineFragment({
  id: "test.keeps",
  contributes: [
    command(Keep, async (ctx, { thread, text }) => {
      const { user = "" } = ctx.runtime.principal();
      const call = {
        thread: String(thread),
        command: Keep.id,
        args: JSON.stringify({ text }),
        within: [],
        at: 1,
      };
      return ctx.get(WaitingCalls).keep(ctx.caller ? user : "", call);
    }),
  ],
});

test("a session shows the changes that wait in it, and they go with it", async () => {
  const { app, run } = await chatRuntime(agents, keeps);
  const { id, surfaceId } = await run(NewSession);
  const tab = new Subscriber("tab", await app.connect());
  await tab.until(() => tab.model(surfaceId)?.waiting);
  expect(tab.model(surfaceId).waiting).toEqual([]);
  await run(Keep, { thread: "org.statewalker.chat/another", text: "two" });
  await run(Keep, { thread: `org.statewalker.chat/${id}`, text: "one" });
  await tab.until(() => tab.model(surfaceId).waiting.length);
  expect(tab.model(surfaceId).waiting).toMatchObject([{ title: "Keep", about: "text: one" }]);
  // all that waits, chat by chat; and how many, in the list of the chats
  const { surfaceId: all } = await run(ShowReviews);
  await tab.until(() => tab.model(all)?.groups);
  const one = `org.statewalker.chat/${id}`;
  const another = "org.statewalker.chat/another";
  const groups = () => tab.model(all).groups.map((g: Json) => [g.session, g.thread, g.title]);
  expect(groups()).toEqual([
    ["", another, "In no chat"],
    [id, one, "New chat"],
  ]);
  const { surfaceId: list } = await run(ShowSessions);
  await tab.until(() => tab.model(list)?.sessions);
  expect(tab.model(list)).toMatchObject({ waiting: 2, sessions: [{ id, waiting: 1 }] });
  // one decided leaves the list, and is among those decided lately
  await run(ReviewChanges, {
    ...{ id, ids: [tab.model(surfaceId).waiting[0].id], uris: [], accept: false },
  });
  await tab.until(() => tab.model(all).lately.length);
  expect(groups()).toEqual([["", another, "In no chat"]]);
  expect(tab.model(all).lately).toMatchObject([
    { session: id, chat: "New chat", title: "Keep", about: "text: one", accepted: false },
  ]);
  await run(Keep, { thread: one, text: "three" });
  await run(DeleteSession, { id, confirm: false });
  await tab.until(() => !tab.model(all).lately.length);
  const left = (await run({ id: "org.statewalker.assistant/waiting-calls" })).calls;
  expect(left).toMatchObject([{ about: "text: two" }]);
});

const Drafted = commandToken("test.keeps/drafted", {
  title: "Drafted",
  input: { thread: s.string() },
  output: s.unknown(),
});
test("files of a draft are accepted in their session, which has their Undo; one changed since is asked about", async () => {
  const uri = "resource://notes/a.md";
  const changes = { mark: "m1", count: 1, files: [uri] };
  const drafts = defineFragment({
    id: "test.keeps",
    contributes: [
      provide(AgentRunHooks, {
        level: "workspace",
        create: () => ({ before: async () => async () => changes }),
      }),
      command(Drafted, async (ctx, { thread }) => {
        const { user = "" } = ctx.runtime.principal();
        const text = new TextEncoder().encode("agent");
        return ctx.get(Drafts).put(
          user,
          {
            ...{ thread: String(thread), path: "/notes/a.md", uri, kind: "file", within: [] },
            ...{ size: text.length, at: 1, base: "", state: "waiting" },
          },
          text,
        );
      }),
    ],
  });
  const { app, run } = await chatRuntime(agents, drafts, files as never);
  const { id, surfaceId } = await run(NewSession);
  const tab = new Subscriber("tab", await app.connect());
  await tab.until(() => tab.model(surfaceId)?.waitingFiles);
  const thread = `org.statewalker.chat/${id}`;
  await run(Drafted, { thread });
  await tab.until(() => tab.model(surfaceId).waitingFiles.length);
  expect(tab.model(surfaceId).waitingFiles).toMatchObject([{ thread, uri, change: "new" }]);
  await run(WriteFile, { uri, text: "mine" });
  const accept = { id, ids: [], uris: [uri], accept: true };
  expect(await run(ReviewChanges, accept)).toEqual({ since: [uri] });
  expect((await run(SessionHistory, { id })).events).toEqual([]);
  expect(await run(ReviewChanges, { ...accept, over: [uri] })).toEqual({});
  expect((await run(ReadFile, { uri })).text).toBe("agent");
  expect((await run(SessionHistory, { id })).events).toMatchObject([
    { role: "tool", text: "", changes: { by: "test.keeps", ...changes } },
  ]);
  await tab.until(() => !tab.model(surfaceId).waitingFiles.length);
  const { surfaceId: list } = await run(ShowSessions);
  await run(ShowWorkbench);
  await tab.until(() => tab.model(list)?.sessions?.length);
  // its agent writes while the question stands: that it can't come back is asked anew
  const asked = () => tab.model(dialogsView("test"))?.dialog as Json;
  const late = tab.act(list, "delete", { id });
  await tab.until(() => asked()?.message.includes("You can undo it"));
  await run(Drafted, { thread });
  await tab.act(dialogsView("test"), "answer", { id: asked().id, choice: "yes" });
  await tab.until(() => asked()?.message.includes("can't be brought back"));
  await tab.act(dialogsView("test"), "answer", { id: asked().id, choice: "cancel" });
  await late;
  await tab.until(() => !asked());
  // a deleted session's draft goes with it, for good: the list asks first, and no Undo is offered
  const ids = async () => (await run(ListSessions)).sessions.map((s: Json) => s.id);
  const answer = async (choice: string) => {
    const deleting = tab.act(list, "delete", { id });
    const dialog = () => tab.model(dialogsView("test"))?.dialog as Json;
    await tab.until(() => dialog());
    expect(dialog().title).toBe("Delete “New chat”?");
    await tab.act(dialogsView("test"), "answer", { id: dialog().id, choice });
    await deleting;
    await tab.until(() => !dialog());
  };
  await answer("cancel");
  expect(await ids()).toEqual([id]);
  await answer("yes");
  expect(await ids()).toEqual([]);
  expect(tab.model(dialogsView("test"))?.notifications ?? []).toEqual([]);
  await expect(run(RestoreSession, { id })).rejects.toMatchObject({ code: "not-found" });
  expect((await run({ id: "org.statewalker.assistant/waiting-calls" })).files).toEqual([]);
});
