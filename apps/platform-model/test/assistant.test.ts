// The assistant application on the platform (statewalker/statewalker-root#847, part of #763):
// statewalker-platform's old apps/assistant rebuilt as fragments. A1: todos, which agents list and
// add to but cannot clear; A2: a tally its server half keeps.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { localHost } from "@statewalker/core.host.node";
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
