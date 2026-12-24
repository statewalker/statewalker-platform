// The help on its test application: gathered from the fragments, searched by text, synonym and
// language, opened on the view in front.

import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { SetLanguage } from "@statewalker/system.workbench/api";
import { expect, test, vi } from "vitest";
import { HELP_TYPE, helpView, ShowHelp, ShowViewHelp } from "../src/api.js";
import type { HelpModel } from "../src/views.js";
import { base, broken, fragments, GARDEN_VIEW, OpenView, PLAIN_VIEW } from "./app.js";

type App = Awaited<ReturnType<typeof testApplication>>;

async function opened(app: App, args: { topic?: string } = {}) {
  const page = new Subscriber("alice", await app.connect());
  const { surfaceId } = await app.run(ShowHelp, args);
  expect(surfaceId).toBe(helpView("alice"));
  const model = () => page.model(surfaceId) as HelpModel;
  await page.until(() => model()?.labels);
  const search = async (query: string) => {
    await app.run(ShowHelp, { query });
    await page.until(() => model().found?.query === query);
    return model().found?.topics.map((o) => o.id) ?? [];
  };
  return { page, surfaceId, model, search };
}

test("the contents are every fragment's pages, by group; a page has its links and related ones", async () => {
  const app = await testApplication(fragments, { owner: "alice" });
  const { page, model } = await opened(app);
  expect(model().contents.map((g) => g.title)).toEqual(["First steps", "Garden"]);
  expect(model().contents[1]?.topics.map((o) => o.title)).toEqual(["Watering", "Beds", "Compost"]);
  expect(model().contents[1]?.topics[1]?.summary).toBe("A bed holds plants.");
  expect(model().vocabulary.map((o) => o.term)).toContain("Plant");
  expect(model().page).toBeNull();

  await app.run(ShowHelp, { topic: "test.garden/beds" });
  await page.until(() => model().page);
  expect(model().page?.text).toContain("[watering](help:test.garden/water)");
  // the one it names first, then the one that shares its words
  expect(model().page?.related.map((o) => o.title)).toEqual(["Compost", "Watering"]);

  // the commands a page explains, with their menu and key
  await app.run(ShowHelp, { topic: "system.help/settings" });
  await page.until(() => model().page?.id === "system.help/settings");
  expect(model().page?.commands[0]).toMatchObject({ menu: "File", key: "Ctrl+," });
  await expect(app.run(ShowHelp, { topic: "test.garden/none" })).rejects.toThrow(
    'No help page "test.garden/none"',
  );
  app.sleep();
});

test("a search finds a page by its text, a word not finished, a keyword and a synonym", async () => {
  const app = await testApplication(fragments, { owner: "alice" });
  const { search, model } = await opened(app);
  expect(await search("morning")).toEqual(["test.garden/water"]);
  expect(await search("morn")).toEqual(["test.garden/water"]);
  expect((await search("irrigation"))[0]).toBe("test.garden/water");
  expect((await search("seedlings")).sort()).toEqual(["test.garden/beds", "test.garden/water"]);
  expect(model().found?.terms.map((o) => o.term)).toEqual(["Plant"]);
  expect(await search("zebra")).toEqual([]);
  app.sleep();
});

test("in the interface language, in English where a page is not translated", async () => {
  const app = await testApplication(fragments, { owner: "alice" });
  await app.run(SetLanguage, { locale: "fr" });
  const { search, model } = await opened(app);
  expect(model().labels.contents).toBe("Sommaire");
  expect(model().contents.map((g) => g.title)).toEqual(["Premiers pas", "Jardin"]);
  expect(await search("matin")).toContain("test.garden/water");
  expect(await search("fleurs")).toContain("test.garden/water");
  expect(await search("leaves")).toContain("test.garden/compost");
  app.sleep();
});

test("F1's command opens the page of the view in front, the contents when it has none", async () => {
  const app = await testApplication(fragments, { owner: "alice" });
  const { page, surfaceId, model } = await opened(app);
  await app.run(OpenView, { type: GARDEN_VIEW });
  await app.run(OpenView, { type: PLAIN_VIEW });
  await app.run(OpenView, { type: PLAIN_VIEW, id: "editor:x" });
  expect(await app.run(ShowViewHelp, { view: GARDEN_VIEW })).toEqual({
    surfaceId,
    topic: "test.garden/beds",
  });
  await page.until(() => model().page?.id === "test.garden/beds");
  // on the help itself, it stays on its page
  await app.run(ShowViewHelp, { view: surfaceId });
  expect(model().page?.id).toBe("test.garden/beds");
  expect(await app.run(ShowViewHelp, { view: PLAIN_VIEW })).toEqual({ surfaceId });
  await page.until(() => !model().page);
  // a file's editor with no page of its own
  expect(await app.run(ShowViewHelp, { view: "editor:x" })).toMatchObject({
    topic: "test.garden/beds",
  });
  expect(await app.run(ShowViewHelp, {})).toEqual({ surfaceId });
  expect(HELP_TYPE).toBe("system.help/view");
  app.sleep();
});

test("without the fragment its pages are gone, and one that fails keeps no other from showing", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const app = await testApplication([...base, broken], { owner: "alice" });
  const { model, search } = await opened(app);
  expect(model().contents.map((g) => g.title)).toEqual(["First steps"]);
  expect(await search("irrigation")).toEqual([]);
  expect(error).toHaveBeenCalled();
  error.mockRestore();
  app.sleep();
});

test("a member who may only read opens pages and searches, in a window of their own", async () => {
  const app = await testApplication(fragments, { owner: "alice" });
  await app.call("share", "bob", "viewer");
  const page = new Subscriber("bob", await app.connect("bob"));
  const { surfaceId } = await app.runAs("bob", ShowHelp, { topic: "test.garden/beds" });
  const model = () => page.model(surfaceId) as HelpModel;
  await page.until(() => model()?.page?.title === "Beds");
  await app.runAs("bob", ShowHelp, { query: "morning" });
  await page.until(() => model().found?.topics.length === 1);
  app.sleep();
});
