// The assistant application on the platform (statewalker/statewalker-root#847, part of #763):
// statewalker-platform's old apps/assistant rebuilt as fragments. A1: todos, which agents list and
// add to but cannot clear; A2: a tally its server half keeps; A3: agent sessions whose tools are
// the commands exposed to agents, under the user's Allow/Ask/Block policy. Here on plain Node,
// which runs no agents: a turn says so, and what needs no model is tested (ask-user, the agent
// context, each member's own Chat view and questions). Turns, tools, the policy, approvals and the
// planner's plugin on statewalker-ai's harness: tests/agents.test.ts and
// fragments/system.agents/tests/tools.test.ts.

import { Subscriber } from "@statewalker/core.host/testing";
import { localHost } from "@statewalker/core.host.node";
import { AskUser, GetContext, History, Send } from "@statewalker/fragment.assistant/api";
import { LastChat } from "@statewalker/fragment.chat/api";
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
import { dialogsView, ShowWorkbench, WORKBENCH_VIEW } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";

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
  await run(ClearTodos, { confirm: false });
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

/** Answers the question on the page once it is there. */
async function yes(tab: Subscriber, title: string) {
  const dialog = () => tab.model(WORKBENCH_VIEW)?.dialog as Json;
  await tab.until(() => dialog()?.title === title);
  await tab.act(WORKBENCH_VIEW, "answer", { id: dialog().id, choice: "yes", values: {} });
}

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
  await run(ShowWorkbench);
  const cleared = tab.act(surfaceId, "clear");
  await yes(tab, "Clear all todos?");
  await cleared;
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

test("agents' tools are the commands exposed to agents; where no agents run a turn says why (A3)", async () => {
  const { h, run } = await assistantRuntime();
  const tools = ((await h.api("runtime", RT, "tools")) as { name: string }[]).map((t) => t.name);
  expect(tools).toEqual(
    expect.arrayContaining(["org_statewalker_todos__list", "org_statewalker_todos__add"]),
  );
  expect(tools).not.toContain("org_statewalker_todos__clear");
  expect(tools.filter((t) => t.startsWith("org_statewalker_assistant__send"))).toEqual([]);
  await expect(run(Send, { text: "hello" })).rejects.toThrow(/unavailable/);
  expect(await run(History)).toEqual({ events: [] });
  // the chat says so before anything is sent, and after
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId } = await run(LastChat);
  await tab.until(() => tab.model(surfaceId)?.silent?.why);
  await tab.act(surfaceId, "send", { text: "hello" });
  await tab.until(() => /unavailable/.test(String(tab.model(surfaceId)?.status ?? "")));
  h.sleep();
});

test("an agent asks the user through ask-user; the answer returns to it (A4)", async () => {
  const { h, run } = await assistantRuntime();
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId: bench } = await run(ShowWorkbench);
  const asked = run(AskUser, { title: "Your name", question: "What is your name?" });
  await tab.until(() => tab.model(bench)?.dialog);
  const dialog = tab.model(bench).dialog;
  expect(dialog).toMatchObject({ title: "Your name", message: "What is your name?" });
  await tab.act(bench, "answer", { id: dialog.id, choice: "ok", values: { answer: "Ada" } });
  expect(await asked).toEqual({ answers: { answer: "Ada" } });
  // with no page to ask, the agent hears so
  h.sleep();
  await expect(run(AskUser, { title: "Again", question: "Still there?" })).rejects.toMatchObject({
    code: "unavailable",
  });
});

test("an agent asks what the open views show: todos describe their items, the chat nothing (A7)", async () => {
  const { h, run } = await assistantRuntime();
  await run(AddTodo, { text: "milk" });
  const tab = new Subscriber("tab", h.connect(RT));
  expect(await run(GetContext)).toEqual({ views: [] }); // nothing open
  await run(ShowTodos);
  await run(LastChat);
  expect(await run(GetContext)).toEqual({
    views: [
      { view: TODOS_VIEW, description: "The user's todo list", content: { items: ["milk"] } },
    ],
  });
  void tab;
  h.sleep();
});

/** Alice's runtime of the assistant application, shared with Bob; both have the page open, Bob's
 * showing the workbench. */
async function twoMembers(RT2: string, level = "write") {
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
  await call(alice, "share", "bob", level);
  const aliceTab = new Subscriber("tab", await h.connectWith(alice, RT2));
  const bobTab = new Subscriber("tab", await h.connectWith(bob, RT2));
  /** The surface of `tab` that shows a dialog, if any. */
  const dialogOf = (tab: Subscriber) => tab.surfaces().find((id) => tab.model(id)?.dialog);
  /** Everything `tab` was sent, once the frames sent with the last one it saw have arrived. */
  const everything = async (tab: Subscriber) => {
    await new Promise((r) => setTimeout(r, 200));
    return JSON.stringify(tab.surfaces().map((id) => tab.model(id)));
  };
  return { h, call, alice, bob, aliceTab, bobTab, dialogOf, everything };
}

test("each member has their own chat: another member never receives it (#324)", async () => {
  const { h, call, alice, bob, aliceTab, bobTab } = await twoMembers("alice/assistant", "read");
  const { surfaceId: hers } = await call(alice, "run", LastChat.id, {});
  await aliceTab.until(() => aliceTab.model(hers)?.labels);
  const { surfaceId: his } = await call(bob, "run", LastChat.id, {});
  await bobTab.until(() => bobTab.model(his)?.labels);
  expect(his).not.toBe(hers);
  expect(bobTab.surfaces()).not.toContain(hers);
  h.sleep();
});

test("an agent's question for a member reaches only that member (#328)", async () => {
  const { h, call, alice, bob, aliceTab, bobTab, dialogOf, everything } =
    await twoMembers("alice/questions");
  await call(bob, "run", ShowWorkbench.id, {});
  await bobTab.until(() => bobTab.model("workbench"));
  const asked = call(alice, "run", AskUser.id, {
    title: "Secret",
    question: "my private question?",
  });
  await aliceTab.until(() => dialogOf(aliceTab));
  const question = dialogOf(aliceTab) as string;
  expect(aliceTab.model(question).dialog.message).toBe("my private question?");
  expect(await everything(bobTab)).not.toContain("my private question");
  // bob cannot answer it, naming its id on the shared workbench
  const id = aliceTab.model(question).dialog.id;
  expect(await bobTab.act("workbench", "answer", { id, choice: "ok" })).toMatchObject({
    ok: false,
  });
  await aliceTab.act(question, "answer", { id, choice: "ok", values: { answer: "Ada" } });
  expect(await asked).toEqual({ answers: { answer: "Ada" } });
  h.sleep();
});

test("a viewer's own question: unavailable at once without a page, asked and answered on theirs (#328, #1020)", async () => {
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
  const ask = () => post(bob, "run", AskUser.id, { title: "T", question: "Q?" });
  // alice's page can't answer for bob
  expect(JSON.stringify(await (await ask()).json())).toMatch(/unavailable/);
  const tab = new Subscriber("tab", await h.connectWith(bob, RT2));
  const asked = ask();
  const own = dialogsView("bob");
  await tab.until(() => tab.model(own)?.dialog?.title === "T");
  const { id } = tab.model(own).dialog;
  await tab.act(own, "answer", { id, choice: "ok", values: { answer: "Ada" } });
  expect(await (await asked).text()).toContain("Ada");
  h.sleep();
}, 10_000);
