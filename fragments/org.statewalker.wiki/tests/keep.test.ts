// An answer kept as a page of a site (statewalker/statewalker-root#1183): its citations as numbers,
// each with the words of its section nearest to what cites it, and the page through the viewer.

import { testApplication } from "@statewalker/core.host.node/testing";
import { Subscriber } from "@statewalker/core.host/testing";
import { defineFragment, provide, withServer } from "@statewalker/core.sdk";
import sitesRuntime from "@statewalker/fragment.sites";
import { server as sitesServer } from "@statewalker/fragment.sites/server";
import { Model } from "@statewalker/system.agents/api";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { ShowWiki } from "../src/api.js";
import { nearest, numbered, saidOf } from "../src/keep.js";
import type { Json } from "./app.js";
import { fragments } from "./app-catalog.js";

test("citations become numbers, and one of nothing is left out", () => {
  const citations = [{ cite: "[[/a.md#x]]" }, { cite: "[[/b.md#y]]" }] as never;
  const text = "One [[/b.md#y]]. Two [[/a.md#x]][[/none.md]].\nEnd [[/none.md]]";
  expect(numbered({ text, citations })).toBe("One [2]. Two [1].\nEnd");
});

test("the words cited are the sentence nearest to what is said of them", () => {
  const text = "It was signed in May. The budget is 1200 euros [[/a.md#x]]. Then [[/b.md]].";
  expect(saidOf(text, "[[/a.md#x]]")).toBe("The budget is 1200 euro");
  const section = "# Contract\n\nIt is long. The agreed budget is 1200 euros. The roof is red.";
  expect(nearest(section, saidOf(text, "[[/a.md#x]]"))).toBe("The agreed budget is 1200 euros.");
  expect(nearest("First. Second.", "nothing alike")).toBe("First.");
  expect(nearest(`word ${"long ".repeat(200)}`, "word").length).toBeLessThanOrEqual(300);
});

test("from the viewer, an answer is added to the site picked, with its sources", async () => {
  const sites = withServer(sitesRuntime, sitesServer);
  // a page given needs no model: none answers
  const away = { ready: async () => false, step: () => Promise.reject(new Error("away")) };
  const agents = defineFragment({
    id: "org.statewalker.wiki.tests-agents",
    contributes: [provide(Model, { level: "workspace", create: () => away })],
  });
  const app = await testApplication([...fragments, agents, sites]);
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  const write = (path: string, text: string) =>
    run(WriteFile, { uri: `resource://notes/${path}`, text });
  await write("guide/setup.md", "# Disk\nRead this. The vector index persists on disk.\n");
  await write("about/contents.md", "---\nsources:\n  - guide/**\n---\n# About\n");
  await run(ShowWorkbench);
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowWiki);
  await tab.until(() => tab.model(surfaceId)?.keeps === true);
  await tab.act(surfaceId, "ask", { question: "vector index", wiki: "notes/guide" });
  await tab.until(() => tab.model(surfaceId).answer?.citations?.length > 0);
  const kept = tab.act(surfaceId, "keep");
  const id = dialogsView("test");
  await tab.until(() => tab.model(id)?.dialog);
  const { dialog } = tab.model(id);
  expect(dialog.inputs[0].value).toBe("vector index");
  await tab.act(id, "answer", { id: dialog.id, choice: "0", values: { title: "Where it is" } });
  await kept;
  expect(tab.model(surfaceId).status).toBe("");
  const { text } = await run(ReadFile, { uri: "resource://notes/about/where-it-is.md" });
  expect(text).toContain("# Where it is\n");
  expect(text).toContain("(../guide/setup.md");
  expect(text).toContain("“The vector index persists on disk.”");
  app.sleep();
}, 30_000);
