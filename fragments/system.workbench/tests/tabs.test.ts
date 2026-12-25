// Which page shows which file's editor: an editor closes with the last tab that shows it.

import { Subscriber } from "@statewalker/core.host/testing";
import { expect, test } from "vitest";
import { PageTabs } from "../src/api.js";
import { OpenTabs } from "../src/tabs.js";
import { start } from "./app.js";

const [A, B, C] = ["a", "b", "c"].map((n) => `editor:resource://w/${n}.md`) as [
  string,
  string,
  string,
];

test("an editor is unused once no page that showed it does", () => {
  const tabs = new OpenTabs(() => true);
  const views = ["explorer", A, B, C];
  // C: opened by an agent, shown by nobody yet
  expect(tabs.show("ann", "p1", [A, B], views)).toEqual({ unused: [], free: [C] });
  expect(tabs.show("bob", "p1", [B], views)).toEqual({ unused: [], free: [C] });
  expect(tabs.show("ann", "p1", [A], views).unused).toEqual([]);
  // told until it is closed
  expect(tabs.show("bob", "p1", [], views).unused).toEqual([B]);
  expect(tabs.show("bob", "p1", [], views).unused).toEqual([B]);
  expect(tabs.show("bob", "p1", [], ["explorer", A, C])).toEqual({ unused: [], free: [C] });
});

test("a page that went is waited for a minute: it may be loading again", () => {
  let now = 0;
  const here = new Set(["p1", "p2"]);
  const tabs = new OpenTabs(
    (page) => here.has(page),
    () => now,
  );
  tabs.show("ann", "p1", [A], [A]);
  here.delete("p1");
  expect(tabs.show("ann", "p2", [], [A]).free).toEqual([]);
  now = 59_000;
  expect(tabs.show("ann", "p2", [], [A]).free).toEqual([]);
  now = 60_000;
  expect(tabs.show("ann", "p2", [], [A]).unused).toEqual([A]);
});

test("a moved file's editor is told to the members who show it", () => {
  const tabs = new OpenTabs(() => true);
  tabs.show("ann", "p1", [A], [A]);
  tabs.show("bob", "p1", [B], [A, B]);
  expect(tabs.moved(A, C)).toEqual(["ann"]);
  expect(tabs.movesOf("ann")).toMatchObject([{ from: A, to: C }]);
  expect(tabs.movesOf("bob")).toEqual([]);
  // held under its new name
  expect(tabs.show("bob", "p1", [B], [B, C]).free).toEqual([]);
});

test("the runtime knows which pages are connected, by the id they claimed", async () => {
  const app = await start();
  const alice = new Subscriber("page-1", await app.connect("alice"));
  await alice.until(() => true);
  expect(await app.run(PageTabs, { page: "page-1", open: [A] })).toEqual({ unused: [], free: [] });
}, 60_000);
