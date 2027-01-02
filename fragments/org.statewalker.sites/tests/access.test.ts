// Who sees and does what: a page never holds what fewer people may read than the page, a reader
// writes nothing, and the explorer's states and actions are each caller's own. And a run that
// goes on after its runtime slept.

import { Subscriber } from "@statewalker/core.host/testing";
import { command, defineFragment } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import { FileActionsFor, FilesInfo } from "@statewalker/system.files/api";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { beforeEach, expect, test } from "vitest";
import { NewSite, ShowSites, SiteStatus, WriteSite } from "../src/api.js";
import { Sites } from "../src/sites.js";
import { type Json, ROOT, SITE, setup } from "./app.js";
import { model, reset } from "./model.js";

beforeEach(reset);

/** Runs every step of a run twice at once, as a host does that gave the runtime up too early. */
const own = declare("org.statewalker.sites.tests");
const Twice = own.command("twice", { title: "Twice", input: {}, output: s.object({}) });
const twice = defineFragment({
  id: "org.statewalker.sites.tests",
  contributes: [
    command(Twice, async (ctx) => {
      const sites = new Sites(ctx.workspace);
      const params = { site: SITE, mode: "write" } as const;
      const both = async <T>(step: () => Promise<T>) => (await Promise.all([step(), step()]))[1];
      await both(() => sites.begin("j1", params));
      while (!(await both(() => sites.work("j1", params, undefined, "alice", ctx.runtime))).done);
      await both(() => sites.finish("j1", params));
      return {};
    }),
  ],
});

const share = async (a: Awaited<ReturnType<typeof setup>>) => {
  await a.app.call("share", "bob", "editor");
  await a.app.call("share", "carol", "viewer");
};

test("a file hidden from some of the site's readers is not used, whoever writes", async () => {
  const a = await setup();
  await share(a);
  await a.app.call("setRules", [{ path: `${ROOT}/src/notes`, mode: "hidden", user: "carol" }]);
  await a.site();
  const budget = (await a.read("about/budget.md")) ?? "";
  expect(budget).toContain("1200");
  expect(budget).not.toMatch(/300|500|bank/);
  expect(await a.read("about/verification.md")).not.toContain("bank");
  expect(await a.read("about/.site/state.json")).not.toContain("bank");
}, 60_000);

test("a page is written again without what became hidden", async () => {
  const a = await setup();
  await share(a);
  await a.site();
  expect(await a.read("about/budget.md")).toContain("300");
  await a.app.call("setRules", [{ path: `${ROOT}/src/notes`, mode: "hidden", user: "carol" }]);
  await a.site();
  expect(await a.read("about/budget.md")).not.toContain("300");
  expect(await a.read("about/.site/state.json")).not.toContain("bank");
}, 60_000);

test("the report repeats nothing of a file hidden since, on the pages this run left", async () => {
  const a = await setup();
  await share(a);
  await a.site();
  expect(await a.read("about/verification.md")).toContain("bank");
  await a.app.call("setRules", [{ path: `${ROOT}/src/notes`, mode: "hidden", user: "carol" }]);
  await a.site({ uri: `${SITE}/planning.md`, page: true });
  const report = await a.read("about/verification.md");
  expect(report).toContain("Planning starts in March");
  expect(report).not.toMatch(/bank|300/);
  expect((await a.states())["budget.md"]).toBe("outdated");
}, 60_000);

test("a reader sees the states, and may write nothing; a hidden site is none", async () => {
  const a = await setup();
  await share(a);
  const as = (user: string, command: { id: string }, args: object): Promise<Json> =>
    a.app.runAs(user, command, args);
  await expect(as("carol", WriteSite, { uri: SITE })).rejects.toThrow();
  await expect(as("carol", NewSite, { from: ROOT, name: "x" })).rejects.toThrow();
  const uris = [`${SITE}/budget.md`, `${SITE}/contents.md`];
  const { files } = await as("carol", FilesInfo, { uris });
  expect(JSON.stringify(files)).toContain("2 to write");
  expect(JSON.stringify(files)).not.toContain(WriteSite.id);
  const titles = async (user: string, uri: string) =>
    (await as(user, FileActionsFor, { uris: [uri] })).actions
      .map((x: Json) => x.title)
      .filter((t: string) => /Writ|Page|Rewrite/.test(t));
  expect(await titles("carol", SITE)).toEqual([]);
  // who may only read is offered the website, and nothing else
  const sites = async (uri: string) =>
    (await as("carol", FileActionsFor, { uris: [uri] })).actions
      .filter((x: Json) => x.command.startsWith("org.statewalker.sites/"))
      .map((x: Json) => x.title);
  expect(await sites(SITE)).toEqual(["Read as a Website"]);
  expect(await sites(`${SITE}/contents.md`)).toEqual(["Read as a Website"]);
  expect(await sites(`${SITE}/budget.md`)).toEqual([]);
  expect(await titles("bob", SITE)).toEqual(["Write the Site"]);
  expect(await titles("bob", `${SITE}/budget.md`)).toEqual([
    "Write This Page Again",
    "Rewrite with a Remark…",
  ]);
  expect(await titles("bob", `${ROOT}/src`)).toEqual(["Write a Site from This Folder…"]);
  await a.app.call("setRules", [{ path: SITE, mode: "hidden", user: "bob" }]);
  await expect(as("bob", SiteStatus, { uri: SITE })).rejects.toThrow();
  await expect(as("bob", WriteSite, { uri: SITE })).rejects.toThrow();
  // an editor's is their own job, as any
  await a.app.call("setRules", []);
  const { job } = await as("bob", WriteSite, { uri: SITE });
  expect(await a.ended(job)).toMatchObject({ status: "complete", starter: "bob" });
}, 60_000);

test("a run goes on after the runtime slept, and asks again for one answer at most", async () => {
  const a = await setup();
  let open = () => {};
  let reached = () => {};
  const half = new Promise<void>((r) => {
    reached = r;
  });
  model.fails = (tool) => {
    if (tool === "section" && model.asked.length > 3) {
      reached();
      model.gate = new Promise<void>((r) => {
        open = r;
      });
    }
    return false;
  };
  const { job } = await a.run(WriteSite, { uri: SITE });
  await half;
  model.fails = () => false;
  const asked = a.app.sleep();
  open();
  await asked;
  expect(await a.ended(job)).toMatchObject({ status: "complete" });
  expect(await a.states()).toEqual({ "budget.md": "current", "planning.md": "current" });
  for (const once of ["facts Budget", "section Budget"])
    expect(model.asked.filter((x) => x === once)).toHaveLength(1);
}, 60_000);

test("each step of a run taken twice at once: no page is passed over", async () => {
  const a = await setup(undefined, undefined, [twice]);
  await a.run(Twice);
  expect(await a.states()).toEqual({ "budget.md": "current", "planning.md": "current" });
  expect(model.asked.filter((x) => x === "section Budget")).toHaveLength(1);
}, 60_000);

test("a person is asked for the name and the sources, then whether to write", async () => {
  const a = await setup("");
  await a.run(ShowWorkbench);
  const tab = new Subscriber("alice", await a.app.connect());
  const id = dialogsView("alice");
  const dialog = () => (tab.model(id) as Json)?.dialog;
  const answer = async (title: string, choice: string, values: object = {}) => {
    await tab.until(() => dialog()?.title === title);
    await tab.act(id, "answer", { id: dialog().id, choice, values });
  };
  const making = a.run(NewSite, { from: `${ROOT}/src` });
  await answer("Write a site", "ok", { name: "Works", sources: "src/**, !**/drafts/**" });
  await answer("Write its pages now?", "cancel");
  expect(await making).toEqual({
    uri: `${ROOT}/Works/contents.md`,
    pages: 1,
    files: 3,
    unread: [],
  });
  expect(await a.read("Works/budget.md")).toBeUndefined();
}, 60_000);

test("the view says that no model answers, and so does New Website, each with its button (#1113)", async () => {
  const a = await setup("");
  await a.run(ShowWorkbench);
  const tab = new Subscriber("alice", await a.app.connect());
  const { surfaceId } = await a.run(ShowSites);
  const view = () => tab.model(surfaceId) as Json;
  await tab.until(() => view()?.make?.length);
  expect(view().missing).toEqual([]);
  model.ready = false;
  const again = await a.run(ShowSites);
  await tab.act(again.surfaceId, "new", {});
  const notes = () => (tab.model(dialogsView("alice")) as Json)?.notifications ?? [];
  await tab.until(() => notes().length);
  expect(notes()[0]).toMatchObject({
    message: "No model is chosen",
    actions: [{ label: "Choose" }],
  });
}, 60_000);
