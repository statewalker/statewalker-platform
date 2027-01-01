// Whose unsaved Word text the browser keeps: the person's who is signed in, and a page's where
// nobody signs in.

import { beforeEach, expect, test, vi } from "vitest";

const page = { noLogin: false, name: undefined as string | undefined };
vi.mock("@statewalker/core.shell.browser/connection", () => ({
  PERSONAL_DATABASE: "statewalker-personal:",
  RUNTIME: "team/app",
  needsNoLogin: async () => page.noLogin,
  browserPerson: { get: async () => (page.name ? { name: page.name } : undefined) },
}));
const { draftStore, setDraftDatabase } = await import("../client/draft-store.js");

const kept = new Map<string, { at: number }>();
const draft = {
  own: new Uint8Array(),
  disk: new Uint8Array(),
  edited: new ArrayBuffer(0),
  told: {},
};
/** A page as it opens, with what the browser has. */
const opens = async (as: typeof page) => {
  Object.assign(page, as);
  setDraftDatabase({
    get: async (key) => kept.get(key) as never,
    put: async (key, entry) => void kept.set(key, entry),
    delete: async (key) => void kept.delete(key),
    tidy: async (stale) => {
      for (const [key, { at }] of kept) if (stale(key, at)) kept.delete(key);
    },
  });
  await draftStore.tidy();
};
beforeEach(() => kept.clear());

test("a page keeps nothing more once its person signed out", async () => {
  await opens({ noLogin: false, name: "ann" });
  await draftStore.put("resource://a.docx", async () => draft);
  expect([...kept.keys()]).toEqual(["ann\nteam/app\nresource://a.docx"]);
  kept.clear();
  // while the document is being written out, too
  await draftStore.put("resource://a.docx", async () => {
    page.name = undefined;
    return draft;
  });
  await draftStore.put("resource://a.docx", async () => draft);
  expect(kept.size).toBe(0);
});

test("a page where nobody signs in keeps its edits, whoever signs in beside it", async () => {
  await opens({ noLogin: true, name: undefined });
  page.name = "ann";
  await draftStore.put("resource://a.docx", async () => draft);
  expect(kept.size).toBe(1);
  // the page of the person leaves them alone, and deletes another person's and the old ones
  kept.set("bob\nteam/app\nresource://a.docx", { at: Date.now() });
  kept.set("ann\nteam/app\nresource://old.docx", { at: 0 });
  await opens({ noLogin: false, name: "ann" });
  expect([...kept.keys()]).toEqual(["\nteam/app\nresource://a.docx"]);
  // nor does it delete the person's
  await draftStore.put("resource://b.docx", async () => draft);
  await opens({ noLogin: true, name: "ann" });
  expect(kept.size).toBe(2);
});
