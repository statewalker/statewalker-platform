// The assistant on its own test application (statewalker-platform#338): the fragment and what it
// requires (system.l10n's L10n, system.workbench's Workbench, the model proxy; the runtime's
// Views), plus a notebook fragment of this test whose commands are what its agents may call. Tested
// through its commands as every caller runs them: sessions on the fake model, the tools, the
// user's policy, ask-user, the agent context and plugins, a turn another fragment keeps.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import {
  command,
  commandToken,
  defineFragment,
  defineServer,
  provide,
} from "@statewalker/core.kernel";
import modelProxy from "@statewalker/fragment.model-proxy";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, SetSetting } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import {
  AgentContext,
  AgentPlugin,
  AskUser,
  chatView,
  GetContext,
  History,
  RunTurn,
  Send,
  ShowChat,
} from "../src/api.js";
import assistant from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: answers are JSON
type Json = any;

// ---- the test's notebook: an agent's read, an agent's write, the user's clear ------------------
const NB = "org.example.notebook";
const NOTES_VIEW = "notebook";
const ListNotes = commandToken<Record<string, never>, { items: string[] }>(`${NB}/list`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: { type: "object", properties: {}, additionalProperties: false },
});
const AddNote = commandToken<{ text: string }, { items: string[] }>(`${NB}/add`, {
  expose: ["agent", "mcp"],
  input: {
    type: "object",
    properties: { text: { type: "string" } },
    required: ["text"],
    additionalProperties: false,
  },
});
const ClearNotes = commandToken<Record<string, never>, { items: string[] }>(`${NB}/clear`);
const notesServer = defineServer({
  list: ({ kv }): string[] => kv.get<string[]>("items") ?? [],
  add: ({ kv }, text: string): string[] => {
    const items = [...(kv.get<string[]>("items") ?? []), text];
    kv.put("items", items);
    return items;
  },
  clear: ({ kv }): string[] => {
    kv.put("items", []);
    return [];
  },
});
const notebook = defineFragment({
  id: NB,
  version: "1.0.0",
  server: notesServer,
  contributes: (f) => [
    command(ListNotes, async () => ({ items: await f.server.list() })),
    command(AddNote, async (_s, { text }) => ({ items: await f.server.add(text) })),
    command(ClearNotes, async () => ({ items: await f.server.clear() })),
    // what an open notebook view shows, for an agent (the AgentContext point)
    provide(AgentContext, {
      level: "workspace",
      create: () => ({
        view: NOTES_VIEW,
        description: "The notebook",
        describe: async () => ({ items: await f.server.list() }),
      }),
    }),
    provide(AgentPlugin, {
      level: "workspace",
      create: () => ({ name: "notebook", instructions: "Keep notes.", skills: ["note-taking"] }),
    }),
  ],
});

const assistantApp = () =>
  testApplication([l10n, workbench, modelProxy, assistant, notebook as never]);
const lastReply = (r: Json) => String(r.events.at(-1)?.text ?? "");

test("a session's tools are the commands exposed to agents, nothing else", async () => {
  const app = await assistantApp();
  const reply = lastReply(await app.run(Send, { text: "tools" }));
  expect(reply).toContain(`${NB}/list`);
  expect(reply).toContain(`${NB}/add`);
  expect(reply).not.toContain(`${NB}/clear`);
  expect(reply).not.toContain("org.statewalker.assistant/send");
  expect(lastReply(await app.run(Send, { text: `call ${NB}/clear` }))).toMatch(/not a tool/i);
  app.sleep();
});

test("reads run, writes ask the user, who allows or denies; the session survives a sleep", async () => {
  const app = await assistantApp();
  await app.run(AddNote, { text: "milk" });
  expect(lastReply(await app.run(Send, { text: `call ${NB}/list` }))).toContain('"milk"');
  const tab = new Subscriber("tab", await app.connect());
  const bench = dialogsView("test"); // the owner's own dialogs: their page alone gets them
  const answer = async (choice: string) => {
    await tab.until(() => tab.model(bench)?.dialog);
    const dialog = tab.model(bench).dialog;
    expect(dialog.title).toContain(`${NB}/add`);
    await tab.act(bench, "answer", { id: dialog.id, choice });
  };
  const allowed = app.run(Send, { text: `call ${NB}/add {"text":"bread"}` });
  await answer("allow");
  expect(lastReply(await allowed)).toContain("bread");
  const denied = app.run(Send, { text: `call ${NB}/add {"text":"cake"}` });
  await tab.until(() => !tab.model(bench)?.dialog);
  await answer("deny");
  expect(lastReply(await denied)).toMatch(/denied/i);
  expect(await app.run(ListNotes)).toEqual({ items: ["milk", "bread"] });
  app.sleep();
  const { events } = await app.run(History);
  expect(events.filter((e: Json) => e.role === "user").length).toBe(3);
  app.sleep();
});

test("a blocked level never asks; bad arguments are refused", async () => {
  const app = await assistantApp();
  await app.run(SetSetting, { key: "org.statewalker.assistant/policy-write", value: "block" });
  expect(lastReply(await app.run(Send, { text: `call ${NB}/add {"text":"x"}` }))).toMatch(
    /blocked/i,
  );
  expect(lastReply(await app.run(Send, { text: `call ${NB}/list {nope` }))).toMatch(/json/i);
  expect(await app.run(ListNotes)).toEqual({ items: [] });
  app.sleep();
});

test("the Chat view sends what is typed and shows the session", async () => {
  const app = await assistantApp();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await app.run(ShowChat);
  expect(surfaceId).toBe(chatView("test")); // the member's own Chat view
  await tab.until(() => tab.model(surfaceId)?.labels);
  await tab.write(surfaceId, "/text", "tools");
  await tab.act(surfaceId, "send");
  await tab.until(() => (tab.model(surfaceId).events ?? []).length === 2);
  expect(tab.model(surfaceId).events[1].text).toContain(`${NB}/list`);
  app.sleep();
});

test("the Chat view streams a turn: busy and its rows growing, events written once (#908)", async () => {
  const app = await assistantApp();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await app.run(ShowChat);
  await tab.until(() => tab.model(surfaceId)?.labels);
  const frames: { path: string; value: Json }[] = [];
  tab.stub.onFrame((direction, frame) => {
    const u = (frame as { updateDataModel?: { surfaceId: string; path: string; value: Json } })
      .updateDataModel;
    if (direction === "in" && u && u.surfaceId === surfaceId)
      frames.push({ path: u.path, value: structuredClone(u.value) });
  });
  await tab.write(surfaceId, "/text", "tools");
  let ended = false;
  const sent = tab.act(surfaceId, "send").then((r) => {
    ended = true;
    return r;
  });
  await tab.until(() => tab.model(surfaceId)?.busy === true);
  await tab.until(() => (tab.model(surfaceId)?.current ?? []).some((r: Json) => r.who === "agent"));
  expect(ended).toBe(false);
  expect(await sent).toEqual({ ok: true });
  const agent = (v: Json) =>
    String((Array.isArray(v) ? v : []).find((r: Json) => r.who === "agent")?.text ?? "");
  const grown = [
    ...new Set(frames.filter((f) => f.path === "/current").map((f) => agent(f.value))),
  ].filter(Boolean);
  expect(grown.length).toBeGreaterThan(1);
  expect(frames.filter((f) => f.path === "/events")).toHaveLength(1);
  expect(tab.model(surfaceId).events[1].text).toContain(`${NB}/list`);
  expect(tab.model(surfaceId).busy).toBe(false);
  app.sleep();
});

test("ask-user asks the user in a dialog; with no page to ask, it is unavailable", async () => {
  const app = await assistantApp();
  const tab = new Subscriber("tab", await app.connect());
  const bench = dialogsView("test");
  const turn = app.run(Send, {
    text: 'call org.statewalker.assistant/ask-user {"title":"Your name","question":"What is your name?"}',
  });
  await tab.until(() => tab.model(bench)?.dialog);
  const dialog = tab.model(bench).dialog;
  expect(dialog).toMatchObject({ title: "Your name", message: "What is your name?" });
  await tab.act(bench, "answer", { id: dialog.id, choice: "ok", values: { answer: "Ada" } });
  expect(lastReply(await turn)).toContain('"answer":"Ada"');
  app.sleep();
  await expect(app.run(AskUser, { title: "Again", question: "Still there?" })).rejects.toThrow(
    /unavailable/,
  );
});

test("plugins join every session; another fragment's turn has the same tools and policy, apart", async () => {
  const app = await assistantApp();
  const plugins = lastReply(await app.run(Send, { text: "plugins" }));
  expect(plugins).toContain("notebook");
  expect(plugins).toContain("note-taking");
  await app.run(AddNote, { text: "milk" });
  const history = [{ role: "user", text: "hello", at: 1 }];
  const { events } = await app.run(RunTurn, { history, text: `call ${NB}/list` });
  expect(events.map((e: Json) => e.role)).toEqual(["user", "tool", "agent"]);
  expect(events[2].text).toContain('"milk"');
  // a write asks the user, and with no page to ask the policy denies it
  expect(
    lastReply(await app.run(RunTurn, { history, text: `call ${NB}/add {"text":"x"}` })),
  ).toMatch(/denied/i);
  // its own session is the assistant's, untouched by those turns
  expect((await app.run(History)).events.filter((e: Json) => e.role === "user").length).toBe(1);
  app.sleep();
});

test("get-context: only open views are described, and the chat describes nothing", async () => {
  const app = await assistantApp();
  const tab = new Subscriber("tab", await app.connect());
  expect(await app.run(GetContext)).toEqual({ views: [] });
  await app.run(ShowChat);
  await tab.until(() => tab.model(chatView("test"))?.labels);
  // the notebook describes its view, but it is not open
  expect(await app.run(GetContext)).toEqual({ views: [] });
  app.sleep();
});

test("each member has their own session and Chat view; an approval reaches only its member", async () => {
  const app = await assistantApp();
  await app.call("share", "bob", "write");
  await app.run(Send, { text: "hello from test" });
  await app.runAs("bob", Send, { text: "hello from bob" });
  const mine = (await app.run(History)).events.filter((e: Json) => e.role === "user");
  const bobs = (await app.runAs("bob", History)).events.filter((e: Json) => e.role === "user");
  expect(mine.map((e: Json) => e.text)).toEqual(["hello from test"]);
  expect(bobs.map((e: Json) => e.text)).toEqual(["hello from bob"]);
  expect((await app.runAs("bob", ShowChat)).surfaceId).toBe(chatView("bob"));
  // bob's write asks bob alone: the owner's page never sees his dialog
  const ownerTab = new Subscriber("owner", await app.connect());
  const bobTab = new Subscriber("bob", await app.connect("bob"));
  const turn = app.runAs("bob", Send, { text: `call ${NB}/add {"text":"by bob"}` });
  await bobTab.until(() => bobTab.model(dialogsView("bob"))?.dialog);
  expect(ownerTab.surfaces()).not.toContain(dialogsView("bob"));
  const dialog = bobTab.model(dialogsView("bob")).dialog;
  await bobTab.act(dialogsView("bob"), "answer", { id: dialog.id, choice: "allow" });
  expect(lastReply(await turn)).toContain("by bob");
  app.sleep();
});
