// The Sites view of each member: every site they may read with its state, and its one button; and
// a new site asked for from it.

import { Subscriber } from "@statewalker/core.host/testing";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { beforeEach, expect, test } from "vitest";
import { ListSites, ShowSites } from "../src/api.js";
import { type Json, ROOT, SITE, setup } from "./app.js";
import { model, reset } from "./model.js";

beforeEach(reset);

type App = Awaited<ReturnType<typeof setup>>;
async function page(a: App, user = "alice") {
  const tab = new Subscriber(user, await a.app.connect(user));
  const { surfaceId } = (await a.app.runAs(user, ShowSites, {})) as { surfaceId: string };
  await tab.until(() => tab.model(surfaceId)?.labels);
  const now = () => tab.model(surfaceId) as Json;
  return {
    tab,
    id: surfaceId,
    now,
    row: () => now().sites?.[0],
    /** Presses the only site's button. */
    go: () => tab.act(surfaceId, "go", now().sites[0].next[0]),
  };
}

test("a site is listed with its state and its one button, through its writing", async () => {
  const a = await setup();
  const { tab, id, now, row, go } = await page(a);
  await tab.until(() => row()?.detail);
  expect(row()).toMatchObject({
    open: [{ title: "About the works", uri: `${SITE}/contents.md` }],
    name: [],
    detail: "Pages to write: 2 of 2",
    next: [{ label: "Write", go: "write", at: SITE }],
  });
  const seen = new Set<string>();
  await go();
  await tab.until(() => {
    seen.add(row().detail);
    return row().next[0]?.label === "Report";
  });
  await a.rest();
  expect([...seen].some((d) => /^(Writing “|Waiting to be)/.test(d))).toBe(true);
  expect(row().detail).toBe("Up to date. Pages: 2");
  expect((await a.run(ListSites)).sites).toEqual([
    { uri: SITE, title: "About the works", state: "current", pages: 2, waiting: 0, failed: 0 },
  ]);
  expect(await go()).toMatchObject({ ok: true });
  expect(now().status).toBe("");

  // the contents page says otherwise: the row does too
  await a.write("about/contents.md", `${await a.read("about/contents.md")}- No page here\n`);
  await tab.until(() => row().detail === "Its contents page has lines to check");
  // and it goes with its folder
  await a.run({ id: "system.files/delete" }, { uri: SITE, confirm: false });
  await tab.until(() => now().sites.length === 0 && now().none);
  expect(now().none).toMatch(/^No site yet\. The assistant/);
  await tab.act(id, "close");
}, 60_000);

test("pages that failed are tried again, and a refusal is told", async () => {
  const a = await setup();
  const { tab, now, row, go } = await page(a);
  await tab.until(() => row()?.next[0]);
  model.fails = () => true;
  await go();
  await tab.until(() => row().next[0]?.label === "Try Again" || now().status);
  await a.rest();
  expect(row().detail).toMatch(/^Pages not written: \d/);
  model.fails = () => false;
  await go();
  await tab.until(() => row().detail === "Up to date. Pages: 2");
}, 60_000);

test("each member sees the sites they may read; a viewer has no buttons", async () => {
  const a = await setup();
  await a.app.call("share", "bob", "editor");
  await a.app.call("share", "carol", "viewer");
  const carol = await page(a, "carol");
  await carol.tab.until(() => carol.row());
  expect(carol.now()).toMatchObject({ make: [] });
  expect(carol.row()).toMatchObject({ open: [], name: [{ title: "About the works" }], next: [] });
  await a.app.call("setRules", [{ path: `${ROOT}/about`, mode: "hidden", user: "bob" }]);
  const bob = await page(a, "bob");
  expect(bob.now()).toMatchObject({ make: [{}], sites: [] });
  expect(await a.app.runAs("bob", ListSites, {})).toEqual({ sites: [] });
  // read only: seen, opened, not written
  await a.app.call("setRules", [{ path: `${ROOT}/about`, mode: "read", user: "bob" }]);
  const again = await page(a, "bob");
  await again.tab.until(() => again.row());
  expect(again.row()).toMatchObject({ open: [{}], next: [] });
}, 60_000);

test("a new site is asked for from the view, which goes on meanwhile", async () => {
  const a = await setup("");
  await a.run(ShowWorkbench);
  const { tab, id, now } = await page(a);
  expect(now().sites).toEqual([]);
  expect(await tab.act(id, "new")).toMatchObject({ ok: true });
  const dialog = () => (tab.model(dialogsView("alice")) as Json)?.dialog;
  const answer = (choice: string, values: object = {}) =>
    tab.act(dialogsView("alice"), "answer", { id: dialog().id, choice, values });
  await tab.until(() => dialog()?.title === "Write a site");
  await answer("ok", { name: "Works", sources: "src/**" });
  await tab.until(() => dialog()?.title === "Write its pages now?");
  await answer("cancel");
  await tab.until(() => now().sites.length === 1);
  expect(now().sites[0]).toMatchObject({ open: [{ title: "Works" }], next: [{ label: "Write" }] });
}, 60_000);
