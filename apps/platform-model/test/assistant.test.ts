// The assistant application on the platform (statewalker/statewalker-root#847, part of #763):
// statewalker-platform's old apps/assistant rebuilt as fragments. A1: todos, which agents list and
// add to but cannot clear; A2: a tally its server half keeps; A3: agent sessions on a fake model
// whose tools are the commands exposed to agents, under the user's Allow/Ask/Block policy.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { localHost } from "@statewalker/core.host.node";
import {
  AskUser,
  CHAT_VIEW,
  GetContext,
  History,
  RunTurn,
  Send,
  ShowChat,
} from "@statewalker/fragment.assistant/api";
import {
  CountTally,
  Increment,
  ResetTally,
  ShowTally,
  TALLY_VIEW,
} from "@statewalker/fragment.tally/api";
import {
  AddTodo,
  ClearTodos,
  ListTodos,
  ShowTodos,
  TODOS_VIEW,
} from "@statewalker/fragment.todos/api";
import { SetSetting, ShowWorkbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const RT = "test/assistant";

async function assistantRuntime() {
  const h = localHost(catalog);
  const run = (command: { id: string }, args: object = {}) =>
    h.api("runtime", RT, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "test",
    application: "org.statewalker.app.assistant",
  });
  return { h, run };
}

test("todos are added, listed oldest first, cleared, and kept across a sleep (A1)", async () => {
  const { h, run } = await assistantRuntime();
  await run(AddTodo, { text: "milk" });
  await run(AddTodo, { text: " bread " });
  await expect(run(AddTodo, { text: " " })).rejects.toThrow(/1 to 200/);
  h.sleep();
  expect(await run(ListTodos)).toEqual({ items: ["milk", "bread"] });
  await run(ClearTodos);
  expect(await run(ListTodos)).toEqual({ items: [] });
});

test("agents list and add todos, never clear them (A1)", async () => {
  const { h } = await assistantRuntime();
  const tools = ((await h.api("runtime", RT, "tools")) as { name: string }[]).map((t) => t.name);
  expect(tools).toEqual(
    expect.arrayContaining(["org_statewalker_todos__list", "org_statewalker_todos__add"]),
  );
  expect(tools).not.toContain("org_statewalker_todos__clear");
});

test("the Todos view adds the text typed and clears for the user (A1)", async () => {
  const { h, run } = await assistantRuntime();
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId } = await run(ShowTodos);
  expect(surfaceId).toBe(TODOS_VIEW);
  await tab.until(() => tab.model(surfaceId)?.labels);
  await tab.write(surfaceId, "/text", "eggs");
  await tab.act(surfaceId, "add");
  await tab.until(() => tab.model(surfaceId).items?.length === 1);
  expect(tab.model(surfaceId).items).toEqual(["eggs"]);
  await run(AddTodo, { text: "jam" }); // an agent's: the view follows
  await tab.until(() => tab.model(surfaceId).items.length === 2);
  await tab.act(surfaceId, "clear");
  await tab.until(() => tab.model(surfaceId).items.length === 0);
  h.sleep();
});

test("the tally counts in its server half, shown by its view's +1 and Reset (A2)", async () => {
  const { h, run } = await assistantRuntime();
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId } = await run(ShowTally);
  expect(surfaceId).toBe(TALLY_VIEW);
  await tab.until(() => tab.model(surfaceId)?.count === 0);
  await tab.act(surfaceId, "increment");
  await run(Increment);
  await tab.until(() => tab.model(surfaceId).count === 2);
  h.sleep();
  expect(await run(CountTally)).toEqual({ count: 2 });
  await run(ResetTally);
  expect(await run(CountTally)).toEqual({ count: 0 });
});

const lastReply = (r: Json) => String(r.events.at(-1)?.text ?? "");

test("a session's tools are the commands exposed to agents, nothing else (A3)", async () => {
  const { run } = await assistantRuntime();
  const reply = lastReply(await run(Send, { text: "tools" }));
  expect(reply).toContain("org.statewalker.todos/list");
  expect(reply).toContain("org.statewalker.todos/add");
  expect(reply).not.toContain("org.statewalker.todos/clear");
  expect(reply).not.toContain("org.statewalker.assistant/send"); // no agent drives a session
  expect(lastReply(await run(Send, { text: "call org.statewalker.todos/clear" }))).toMatch(
    /not a tool/i,
  );
});

test("reads run (allow), writes ask the user, who allows or denies (A3)", async () => {
  const { h, run } = await assistantRuntime();
  await run(AddTodo, { text: "milk" });
  expect(lastReply(await run(Send, { text: "call org.statewalker.todos/list" }))).toContain(
    '"milk"',
  );
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId: bench } = await run(ShowWorkbench);
  const answer = async (choice: string) => {
    await tab.until(() => tab.model(bench)?.dialog);
    const dialog = tab.model(bench).dialog;
    expect(dialog.title).toContain("org.statewalker.todos/add");
    await tab.act(bench, "answer", { id: dialog.id, choice });
  };
  const allowed = run(Send, { text: 'call org.statewalker.todos/add {"text":"bread"}' });
  await answer("allow");
  expect(lastReply(await allowed)).toContain("bread");
  const denied = run(Send, { text: 'call org.statewalker.todos/add {"text":"cake"}' });
  await tab.until(() => !tab.model(bench)?.dialog);
  await answer("deny");
  expect(lastReply(await denied)).toMatch(/denied/i);
  expect(await run(ListTodos)).toEqual({ items: ["milk", "bread"] });
  h.sleep();
});

test("a blocked level never asks; bad arguments are refused; the session is kept (A3)", async () => {
  const { h, run } = await assistantRuntime();
  await run(SetSetting, { key: "org.statewalker.assistant/policy-write", value: "block" });
  expect(
    lastReply(await run(Send, { text: 'call org.statewalker.todos/add {"text":"x"}' })),
  ).toMatch(/blocked/i);
  expect(lastReply(await run(Send, { text: "call org.statewalker.todos/list {nope" }))).toMatch(
    /json/i,
  );
  expect(lastReply(await run(Send, { text: "call org.statewalker.todos/add {}" }))).toMatch(
    /invalid|blocked/i,
  );
  h.sleep();
  const { events } = await run(History);
  expect(events.filter((e: Json) => e.role === "user").length).toBe(3);
  expect(await run(ListTodos)).toEqual({ items: [] });
});

test("the Chat view sends what is typed and shows the session (A3)", async () => {
  const { h, run } = await assistantRuntime();
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId } = await run(ShowChat);
  expect(surfaceId).toBe(CHAT_VIEW);
  await tab.until(() => tab.model(surfaceId)?.labels);
  await tab.write(surfaceId, "/text", "tools");
  await tab.act(surfaceId, "send");
  await tab.until(() => (tab.model(surfaceId).events ?? []).length === 2);
  expect(tab.model(surfaceId).events[1].text).toContain("org.statewalker.todos/list");
  h.sleep();
});

test("an agent asks the user through ask-user; the answer returns to the turn (A4)", async () => {
  const { h, run } = await assistantRuntime();
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId: bench } = await run(ShowWorkbench);
  const turn = run(Send, {
    text: 'call org.statewalker.assistant/ask-user {"title":"Your name","question":"What is your name?"}',
  });
  await tab.until(() => tab.model(bench)?.dialog);
  const dialog = tab.model(bench).dialog;
  expect(dialog).toMatchObject({ title: "Your name", message: "What is your name?" });
  await tab.act(bench, "answer", { id: dialog.id, choice: "ok", values: { answer: "Ada" } });
  expect(lastReply(await turn)).toContain('"answer":"Ada"');
  // with no page to ask, the agent hears so
  h.sleep();
  await expect(run(AskUser, { title: "Again", question: "Still there?" })).rejects.toThrow(
    /unavailable/,
  );
});

test("an agent asks what the open views show: todos describe their items, the chat nothing (A7)", async () => {
  const { h, run } = await assistantRuntime();
  await run(AddTodo, { text: "milk" });
  const tab = new Subscriber("tab", h.connect(RT));
  expect(await run(GetContext)).toEqual({ views: [] }); // nothing open
  await run(ShowTodos);
  await run(ShowChat);
  expect(await run(GetContext)).toEqual({
    views: [
      { view: TODOS_VIEW, description: "The user's todo list", content: { items: ["milk"] } },
    ],
  });
  // an agent's tool, a read
  expect(
    lastReply(await run(Send, { text: "call org.statewalker.assistant/get-context" })),
  ).toContain('"items":["milk"]');
  void tab;
  h.sleep();
});

test("fragments' agent plugins join every session: the planner's instructions and skill (A6)", async () => {
  const { run } = await assistantRuntime();
  const reply = lastReply(await run(Send, { text: "plugins" }));
  expect(reply).toContain("org.statewalker.planner");
  expect(reply).toContain("day-plan");
});

test("another fragment runs a turn on its own session: the same tools and policy, its history apart (A8)", async () => {
  const { run } = await assistantRuntime();
  await run(AddTodo, { text: "milk" });
  const history = [{ role: "user", text: "hello", at: 1 }];
  const { events } = await run(RunTurn, { history, text: "call org.statewalker.todos/list" });
  expect(events.map((e: Json) => e.role)).toEqual(["user", "tool", "agent"]);
  expect(events[2].text).toContain('"milk"');
  // a write asks the user, and with no page to ask the policy denies it
  const denied = await run(RunTurn, {
    history,
    text: 'call org.statewalker.todos/add {"text":"x"}',
  });
  expect(lastReply(denied)).toMatch(/denied/i);
  // the assistant's own session is untouched
  expect(await run(History)).toEqual({ events: [] });
  // no agent runs turns
  expect((await run(RunTurn, { history: [], text: "tools" })).events[1].text).not.toContain(
    "org.statewalker.assistant/turn",
  );
});

test("each member has their own session and Chat view: another member never receives it (#324)", async () => {
  const h = localHost(catalog, { debug: true });
  const RT2 = "alice/assistant";
  const call = async (token: string, method: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT2, args }),
      }),
    );
    const answer = (await res.json()) as Json;
    expect(res.status, JSON.stringify(answer)).toBe(200);
    return answer.value as Json;
  };
  const [alice, bob] = await Promise.all([h.login("alice"), h.login("bob")]);
  await call(alice, "create", {
    id: RT2,
    owner: "alice",
    application: "org.statewalker.app.assistant",
  });
  await call(alice, "share", "bob", "read");
  const aliceTab = new Subscriber("tab", await h.connectWith(alice, RT2));
  const bobTab = new Subscriber("tab", await h.connectWith(bob, RT2));
  const { surfaceId: hers } = await call(alice, "run", ShowChat.id, {});
  await call(alice, "run", Send.id, { text: "my private plan" });
  await aliceTab.until(() => (aliceTab.model(hers)?.events ?? []).length >= 2);
  // bob opens his own: empty, and alice's never reaches his page
  const { surfaceId: his } = await call(bob, "run", ShowChat.id, {});
  await bobTab.until(() => bobTab.model(his)?.labels);
  expect(his).not.toBe(hers);
  expect(bobTab.surfaces()).not.toContain(hers);
  expect(JSON.stringify(bobTab.surfaces().map((id) => bobTab.model(id)))).not.toContain(
    "my private plan",
  );
  expect(await call(bob, "run", History.id, {})).toEqual({ events: [] });
  expect((await call(alice, "run", History.id, {})).events[0].text).toBe("my private plan");
  h.sleep();
});

/** Alice's runtime of the assistant application, shared with Bob as editor; both have the page
 * open, Bob's showing the workbench. */
async function twoMembers(RT2: string) {
  const h = localHost(catalog, { debug: true });
  const call = async (token: string, method: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT2, args }),
      }),
    );
    const answer = (await res.json()) as Json;
    expect(res.status, JSON.stringify(answer)).toBe(200);
    return answer.value as Json;
  };
  const [alice, bob] = await Promise.all([h.login("alice"), h.login("bob")]);
  await call(alice, "create", {
    id: RT2,
    owner: "alice",
    application: "org.statewalker.app.assistant",
  });
  await call(alice, "share", "bob", "write");
  const alicePort = await h.connectWith(alice, RT2);
  const aliceTab = new Subscriber("tab", alicePort);
  const bobTab = new Subscriber("tab", await h.connectWith(bob, RT2));
  await call(bob, "run", ShowWorkbench.id, {});
  await bobTab.until(() => bobTab.model("workbench"));
  /** The surface of `tab` that shows a dialog, if any. */
  const dialogOf = (tab: Subscriber) => tab.surfaces().find((id) => tab.model(id)?.dialog);
  /** Everything `tab` was sent, once the frames sent with the last one it saw have arrived. */
  const everything = async (tab: Subscriber) => {
    await new Promise((r) => setTimeout(r, 200));
    return JSON.stringify(tab.surfaces().map((id) => tab.model(id)));
  };
  return { h, call, alice, bob, alicePort, aliceTab, bobTab, dialogOf, everything };
}

test("an approval reaches only the member whose call it approves (#328)", async () => {
  const { h, call, alice, aliceTab, bobTab, dialogOf, everything } =
    await twoMembers("alice/approvals");
  // a write asks alice to approve it; her approval shows on her page alone
  const turn = call(alice, "run", Send.id, {
    text: 'call org.statewalker.todos/add {"text":"my private note"}',
  });
  await aliceTab.until(() => dialogOf(aliceTab));
  const approval = dialogOf(aliceTab) as string;
  expect(aliceTab.model(approval).dialog.message).toContain("my private note");
  expect(await everything(bobTab)).not.toContain("my private note");
  expect(dialogOf(bobTab)).toBeUndefined();
  // bob cannot answer it either, naming its id on the shared workbench
  const id = aliceTab.model(approval).dialog.id;
  expect(await bobTab.act("workbench", "answer", { id, choice: "allow" })).toMatchObject({
    ok: false,
  });
  expect(await aliceTab.act(approval, "answer", { id, choice: "allow" })).toEqual({ ok: true });
  expect(lastReply(await turn)).not.toMatch(/denied/i);
  expect(await call(alice, "run", ListTodos.id, {})).toEqual({ items: ["my private note"] });
  await aliceTab.until(() => !dialogOf(aliceTab));
  h.sleep();
});

test("an approval for a member with no page open is denied, not left to another's page (#328)", async () => {
  const { h, call, alice, alicePort, bobTab, everything } = await twoMembers("alice/no-page");
  (alicePort as unknown as MessagePort).close(); // alice closes her page
  await new Promise((r) => setTimeout(r, 50));
  // bob's page is open, but only alice may answer for her call: nobody can, so it is denied
  const { events } = await call(alice, "run", Send.id, {
    text: 'call org.statewalker.todos/add {"text":"my private note"}',
  });
  expect(lastReply({ events })).toMatch(/denied/i);
  expect(await everything(bobTab)).not.toContain("my private note");
  h.sleep();
});

test("an agent's question in a member's turn reaches only that member (#328)", async () => {
  const { h, call, alice, aliceTab, bobTab, dialogOf, everything } =
    await twoMembers("alice/questions");
  const asked = call(alice, "run", Send.id, {
    text: 'call org.statewalker.assistant/ask-user {"title":"Secret","question":"my private question?"}',
  });
  await aliceTab.until(() => dialogOf(aliceTab));
  const question = dialogOf(aliceTab) as string;
  expect(aliceTab.model(question).dialog.message).toBe("my private question?");
  expect(await everything(bobTab)).not.toContain("my private question");
  const id = aliceTab.model(question).dialog.id;
  await aliceTab.act(question, "answer", { id, choice: "ok", values: { answer: "Ada" } });
  expect(lastReply(await asked)).toContain('"answer":"Ada"');
  h.sleep();
});

test("a viewer's own question is unavailable at once: their page cannot answer it (#328)", async () => {
  const h = localHost(catalog, { debug: true });
  const RT2 = "alice/viewer-asks";
  const post = (token: string, method: string, ...args: unknown[]) =>
    h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT2, args }),
      }),
    );
  const [alice, bob] = await Promise.all([h.login("alice"), h.login("bob")]);
  await post(alice, "create", {
    id: RT2,
    owner: "alice",
    application: "org.statewalker.app.assistant",
  });
  await post(alice, "share", "bob", "read");
  new Subscriber("tab", await h.connectWith(alice, RT2));
  new Subscriber("tab", await h.connectWith(bob, RT2)); // read-only: it runs no action
  const res = await post(bob, "run", AskUser.id, { title: "T", question: "Q?" });
  expect(JSON.stringify(await res.json())).toMatch(/unavailable/);
  h.sleep();
}, 10_000);
