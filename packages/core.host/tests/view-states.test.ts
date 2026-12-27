// The states kept of the views people have open: how much is kept, whose, and the view objects
// their pages read them from.

import { viewStateId } from "@statewalker/core.sdk/views";
import { expect, test } from "vitest";
import { RuntimeViews } from "../src/index.js";
import { Subscriber } from "../src/testing.js";
import {
  MAX_STATE,
  MAX_STATES,
  MAX_STATES_SIZE,
  memoryKv,
  ViewStateStore,
} from "../src/view-states.js";

const store = () => {
  let now = 0;
  const kv = memoryKv();
  return { kv, states: new ViewStateStore(kv, () => ++now) };
};

test("keeps the last state of a view, per member, also for the store read again", () => {
  const { kv, states } = store();
  states.put("ann", "v", { zoom: 1 }, "p1");
  states.put("ann", "v", { zoom: 2 }, "p2");
  states.put("a/n n", "v", { zoom: 3 });
  const again = new ViewStateStore(kv);
  expect(again.get("ann", "v")).toMatchObject({ state: { zoom: 2 }, page: "p2" });
  expect(again.get("a/n n", "v")?.state).toEqual({ zoom: 3 });
  expect(again.views("a")).toEqual([]);
  again.put("ann", "v", {});
  expect(again.views("ann")).toEqual([]);
});

test("a state too long is not kept, and the one before stays", () => {
  const { states } = store();
  states.put("ann", "v", { zoom: 1 });
  expect(states.put("ann", "v", { text: "x".repeat(MAX_STATE) })).toBeUndefined();
  expect(states.get("ann", "v")?.state).toEqual({ zoom: 1 });
});

test("beyond the most kept, by number or by length, a member's oldest go; no one else's do", () => {
  const { states } = store();
  states.put("bob", "v", { zoom: 1 });
  for (let i = 0; i < MAX_STATES; i++) states.put("ann", `v${i}`, { i });
  states.put("ann", "v0", { again: true });
  expect(states.put("ann", "new", { i: 1 })).toEqual(["v1"]);
  expect(states.views("ann")).toHaveLength(MAX_STATES);
  expect(states.get("ann", "v1")).toBeUndefined();
  expect(states.get("ann", "v0")?.state).toEqual({ again: true });

  const long = { text: "x".repeat(MAX_STATE - 200) };
  for (let i = 0; i < 20; i++) states.put("ann", `long${i}`, long);
  const size = states
    .views("ann")
    .reduce((n, v) => n + JSON.stringify(states.get("ann", v)).length, 0);
  expect(size).toBeLessThanOrEqual(MAX_STATES_SIZE);
  expect(states.get("ann", "long19")).toBeDefined();
  expect(states.get("bob", "v")).toBeDefined();
});

test("a view that is another now takes its states along; a member who left leaves none", () => {
  const { states } = store();
  states.put("ann", "from", { zoom: 1 });
  states.put("bob", "from", { zoom: 2 });
  states.put("bob", "other", { zoom: 3 });
  expect(states.moved("from", "to").sort()).toEqual(["ann", "bob"]);
  expect(states.get("ann", "to")?.state).toEqual({ zoom: 1 });
  expect(states.get("ann", "from")).toBeUndefined();
  states.forget("bob");
  expect(states.views("bob")).toEqual([]);
  expect(states.views("ann")).toEqual(["to"]);
});

test("the view objects are the member's, out of the list and the snapshot, and go with their last page", async () => {
  const views = new RuntimeViews(() => undefined, {} as never);
  const ports: MessagePort[] = [];
  const connect = (id: string, user: string) => {
    const { port1, port2 } = new MessageChannel();
    ports.push(port1, port2);
    const stop = views.serve(port1, { user, readOnly: false });
    return { client: new Subscriber(id, port2), stop };
  };
  const one = connect("one", "ann");
  const two = connect("two", "ann");
  const bob = connect("bob", "bob");
  const id = viewStateId("ann", "v");
  await views.keepState("v", { zoom: 1 }, "ann", "one");
  await two.client.until(() => two.client.model(id)?.state);
  expect(two.client.model(id)).toMatchObject({ view: "v", state: { zoom: 1 }, page: "one" });
  expect(bob.client.surfaces()).toEqual([]);
  expect(views.list()).toEqual([]);
  expect(views.snapshot()).toEqual([]);

  await views.moveStates("v", "w");
  const moved = viewStateId("ann", "w");
  await two.client.until(() => two.client.model(moved) && !two.client.model(id));
  one.stop();
  expect(views.hub.get(moved)).toBeDefined();
  two.stop();
  expect(views.hub.get(moved)).toBeUndefined();
  // told as the page closed: kept, and shown to nobody
  await views.keepState("w", { zoom: 5 }, "ann", "two");
  expect(views.hub.get(moved)).toBeUndefined();
  const three = connect("three", "ann");
  expect(await views.openStates("ann")).toEqual([moved]);
  await three.client.until(() => three.client.model(moved)?.state?.zoom === 5);
  for (const p of ports) p.close();
});
