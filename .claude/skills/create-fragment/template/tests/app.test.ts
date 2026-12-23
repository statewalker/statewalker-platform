// The bookmarks fragment on its own test application: its commands as people, agents and MCP run
// them, its view on a subscriber, what survives a sleep, what a stranger is refused.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { commandsOf } from "@statewalker/core.sdk";
import l10n from "@statewalker/system.l10n";
import { expect, test } from "vitest";
import * as api from "../src/api.js";

// its runtime half and its server part, paired from its package's entries (`.`, `./server`)
const bookmarks = await fragmentPackage(new URL("..", import.meta.url));
const ADA = { url: "https://example.org/ada", title: "Ada" };

async function bookmarksApp() {
  const app = await testApplication([l10n, bookmarks], { owner: "alice" });
  return { app, b: commandsOf(app, api) };
}

test("add and list; the list survives a sleep", async () => {
  const { app, b } = await bookmarksApp();
  expect(await b.addBookmark({ ...ADA, title: " Ada " })).toEqual({ items: [ADA] });
  app.sleep();
  expect(await b.listBookmarks({})).toEqual({ items: [ADA] });
}, 60_000);

test("a refused input, and each declared error", async () => {
  const { b } = await bookmarksApp();
  await expect(b.addBookmark({ url: "ftp://x", title: "x" })).rejects.toThrow(/http or https/);
  await expect(b.addBookmark({ ...ADA, title: " " })).rejects.toThrow(/1 to 200/);
  await b.addBookmark(ADA);
  await expect(b.addBookmark(ADA)).rejects.toThrow(`Already bookmarked: "${ADA.url}"`);
  // a failure keeps its code and data: assert on them, not on the translated message
  await expect(b.removeBookmark({ url: "https://nowhere" })).rejects.toMatchObject({
    code: "not-found",
    data: { url: "https://nowhere" },
  });
}, 60_000);

test("the view adds the bookmark typed, shows it, and removes it from its row", async () => {
  const { app, b } = await bookmarksApp();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await b.showBookmarks({});
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(tab.model(surfaceId).title).toBe("Bookmarks");
  await tab.write(surfaceId, "/url", ADA.url);
  await tab.write(surfaceId, "/name", ADA.title);
  expect(await tab.act(surfaceId, "add")).toEqual({ ok: true });
  await tab.until(() => tab.model(surfaceId).items?.length === 1);
  await b.addBookmark({ url: "https://example.org/bob", title: "Bob" }); // elsewhere: it reloads
  await tab.until(() => tab.model(surfaceId).items?.length === 2);
  expect(await tab.act(surfaceId, "remove", { url: ADA.url })).toEqual({ ok: true });
  await tab.until(() => tab.model(surfaceId).items?.length === 1);
}, 60_000);

test("agents and MCP get add, list and remove, not the view; a stranger is refused", async () => {
  const { app } = await bookmarksApp();
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools).toEqual(
    expect.arrayContaining([
      "org_statewalker_bookmarks__add",
      "org_statewalker_bookmarks__list",
      "org_statewalker_bookmarks__remove",
    ]),
  );
  expect(tools).not.toContain("org_statewalker_bookmarks__show");
  await expect(app.runAs("mallory", api.AddBookmark, ADA)).rejects.toThrow();
}, 60_000);
