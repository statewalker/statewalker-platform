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

test("a page that leaves is waited for a minute: it may be loading again", () => {
  let now = 0;
  const tabs = new OpenTabs(
    () => false,
    () => now,
  );
  tabs.show("ann", "p1", [A], [A]);
  expect(tabs.show("ann", "p1", [A], [A], true).unused).toEqual([]);
  now = 59_000;
  expect(tabs.show("ann", "p2", [], [A]).free).toEqual([]);
  now = 60_000;
  expect(tabs.show("ann", "p2", [], [A]).unused).toEqual([A]);
  // one that left and is back holds its files again
  tabs.show("ann", "p1", [A], [A], true);
  tabs.show("ann", "p1", [A], [A]);
  now = 200_000;
  expect(tabs.show("ann", "p2", [], [A]).unused).toEqual([]);
});

test("a page that only lost its connection keeps its editors: what was typed there may come", () => {
  let now = 0;
  const here = new Set(["p1", "p2"]);
  const tabs = new OpenTabs(
    (page) => here.has(page),
    () => now,
  );
  tabs.show("ann", "p1", [A], [A]);
  here.delete("p1");
  now = 48 * 3600_000;
  expect(tabs.show("ann", "p2", [], [A])).toEqual({ unused: [], free: [] });
});

test("of a member's many pages, the oldest that are not connected are forgotten", () => {
  const tabs = new OpenTabs((page) => page === "here" || page === "p60");
  tabs.show("ann", "here", [A], [A, B, C]);
  tabs.show("ann", "p0", [B], [A, B, C]);
  tabs.show("bob", "p0", [C], [A, B, C]);
  for (let n = 1; n <= 60; n++) tabs.show("ann", `p${n}`, [], [A, B, C]);
  expect(tabs.show("ann", "p60", [], [A, B, C]).unused).toEqual([B]);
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
  expect(await app.run(PageTabs, { page: "page-1", open: [A] })).toMatchObject({
    unused: [],
    free: [],
  });
}, 60_000);
