// The perspectives a person makes: views put in other places, places saved under a name, shared and
// deleted, and those an agent proposes.

import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { command, defineFragment, type SavedPerspective, withCaller } from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { declare, s } from "@statewalker/core.sdk/schema";
import l10n from "@statewalker/system.l10n";
import { expect, test } from "vitest";
import {
  ChoosePerspective,
  DeletePerspective,
  dialogsView,
  ListPerspectives,
  PageTabs,
  PlaceViews,
  SavePerspective,
  SetSetting,
  SharePerspective,
} from "../src/api.js";
import workbench from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
type Json = any;

const ID = "org.example.views";
const view = (name: string, tags: string[], output: object = { surfaceId: s.string() }) =>
  command(
    declare(ID).command(name, {
      title: name,
      access: "read",
      tags,
      output: s.object(output as { surfaceId: ReturnType<typeof s.string> }),
    }),
    async () => ({ surfaceId: name }),
    { menu: { menu: "view", icon: "folder" } },
  );
/** The caller's agent proposes one. */
const Propose = declare(ID).command("propose", {
  title: "Propose",
  input: { args: s.unknown() },
  output: s.unknown(),
});
const views = defineFragment({
  id: ID,
  contributes: [
    command(Propose, async (ctx, { args }) =>
      withCaller(ctx, asAgent(ctx.caller as string, "assistant")).runtime.run(
        SavePerspective,
        args as never,
      ),
    ),
    view("explorer", ["files"]),
    view("git", ["development"]),
    view("notes", ["notes"]),
    view("erase", ["trash"], { erased: s.string() }),
  ],
});
const at = (name: string) => `${ID}/${name}`;
const desk = { id: "desk", title: "Desk", icon: "folder", views: [at("git")], takes: ["files"] };

async function open() {
  const app = await testApplication([workbench, l10n, views], { owner: "alice" });
  await app.call("share", "bob", "editor");
  await app.call("share", "carol", "viewer");
  const page = async (user: string) => {
    const tab = new Subscriber(user, await app.connect(user));
    await app.runAs(user, PageTabs, { page: user, open: [] });
    const model = () => (tab.model(dialogsView(user)) as Json) ?? {};
    await tab.until(() => model().perspectives !== undefined);
    return { tab, model, mine: () => model().perspectives as SavedPerspective[] };
  };
  return { app, page };
}

test("where a member wants views to stand is theirs, and is undone as a whole", async () => {
  const { app, page } = await open();
  const [alice, carol] = [await page("alice"), await page("carol")];
  const moved = { [at("git")]: ["files"], [at("notes")]: [], "x/gone": ["files"] };
  await app.runAs("carol", PlaceViews, { perspective: "p", views: moved });
  // the views that run alone
  await carol.tab.until(() => !!carol.model().placed.p);
  expect(carol.model().placed).toEqual({ p: { [at("git")]: ["files"], [at("notes")]: [] } });
  expect(alice.model().placed).toEqual({});
  expect(alice.model().placeable).toContain(at("git"));
  expect(alice.model().placeable).not.toContain(at("erase"));
  await app.runAs("carol", PlaceViews, { perspective: "p", views: {} });
  await carol.tab.until(() => !carol.model().placed.p && carol.model().notifications.length);
  const [{ actions }] = carol.model().notifications;
  expect(actions[0]).toMatchObject({ command: PlaceViews.id, args: { views: moved } });
  for (const key of ["perspectives", "own-perspectives"])
    await expect(
      app.run(SetSetting, { key: `system.workbench/members.${key}`, value: {} }),
    ).rejects.toThrow();
  app.sleep();
});

test("one saved is its maker's until they share it, and opens views only", async () => {
  const { app, page } = await open();
  const [bob, carol] = [await page("bob"), await page("carol")];
  const places = [{ ...desk, views: [at("git"), at("erase")] }];
  const { perspective: id } = (await app.runAs("bob", SavePerspective, {
    title: "My desk",
    icon: "https://example.org/spy.png",
    places,
    shared: false,
  })) as { perspective: string };
  await bob.tab.until(() => bob.mine().length === 1);
  expect(bob.mine()[0]).toEqual({
    id,
    title: "My desk",
    icon: "layout-grid",
    mine: true,
    shared: false,
    without: [],
    places: [
      {
        ...desk,
        views: [
          at("git"),
          at("explorer"),
          "system.workbench/outline",
          "system.workbench/properties",
        ],
      },
    ],
  });
  expect(carol.mine()).toEqual([]);

  await bob.tab.until(() => bob.model().perspective === id);
  // changed by its maker, it changes for all
  const views = { [at("explorer")]: [], [at("notes")]: ["desk"] };
  await app.runAs("bob", PlaceViews, { perspective: id, views });
  const changed = [
    at("git"),
    "system.workbench/outline",
    "system.workbench/properties",
    at("notes"),
  ];
  await bob.tab.until(
    () =>
      JSON.stringify(bob.mine()[0]?.places[0]?.views.slice().sort()) ===
      JSON.stringify(changed.slice().sort()),
  );

  await app.runAs("bob", SharePerspective, { perspective: id, shared: true });
  await carol.tab.until(() => carol.mine().length === 1);
  expect(carol.mine()[0]).toMatchObject({ id, mine: false, shared: true });
  // not hers to change, and who only reads shares nothing
  await expect(
    app.runAs("carol", SavePerspective, { perspective: id, title: "Hers", places }),
  ).rejects.toThrow();
  await expect(
    app.runAs("carol", DeletePerspective, { perspective: id, confirm: false }),
  ).rejects.toThrow();
  await app.runAs("carol", SavePerspective, { title: "Hers", places, shared: true });
  expect(bob.mine()).toHaveLength(1);

  // the sharing ends after a question, and is brought back; who works in it is told why it goes
  await app.runAs("carol", ChoosePerspective, { perspective: id });
  const said = (one: typeof bob) =>
    one.model().notifications.map((n: { message: string }) => n.message);
  const offered = async (one: typeof bob, after: string) => {
    const its = () =>
      one.model().notifications.find((n: { message: string }) => n.message.includes(after));
    await one.tab.until(() => !!its());
    return its().actions;
  };
  await bob.tab.until(() => said(bob).some((text: string) => text.includes("is shared")));
  const stopping = app.runAs("bob", SharePerspective, { perspective: id, shared: false });
  await bob.tab.until(() => !!bob.model().dialog);
  expect(carol.mine().some((one) => one.id === id)).toBe(true);
  await bob.tab.act(dialogsView("bob"), "answer", { id: bob.model().dialog.id, choice: "yes" });
  await stopping;
  await carol.tab.until(() =>
    said(carol).some((text: string) => text.startsWith("bob no longer shares the perspective")),
  );
  const [again] = await offered(bob, "is yours alone again");
  await app.runAs("bob", { id: again.command } as never, again.args);
  await carol.tab.until(() => carol.mine().some((one) => one.id === id && one.shared));

  // deleted, and brought back as it was
  const deleting = app.runAs("bob", DeletePerspective, { perspective: id });
  await bob.tab.until(() => !!bob.model().dialog);
  await bob.tab.act(dialogsView("bob"), "answer", { id: bob.model().dialog.id, choice: "yes" });
  await deleting;
  const [undo] = await offered(bob, "Deleted the perspective");
  await app.runAs("bob", { id: undo.command } as never, undo.args);
  await carol.tab.until(() => carol.mine().some((one) => one.id === id && one.shared));
  // the owner takes back what was shared; its maker keeps it
  await app.run(DeletePerspective, { perspective: id, confirm: false });
  await carol.tab.until(() => carol.mine().every((one) => one.id !== id));
  await bob.tab.until(() => bob.mine().length === 1 && !bob.mine()[0]?.shared);
  app.sleep();
});

test("what an agent proposes is kept once its person says yes", async () => {
  const { app, page } = await open();
  const alice = await page("alice");
  const asked = (args: object) =>
    app.run(Propose, { args: { title: "Trip", ...args } }) as Promise<Json>;
  await expect(asked({ places: [{ title: "Plan", views: [at("erase")] }] })).rejects.toThrow();
  const answer = async (
    choice: string,
    args = { places: [{ title: "Plan", views: [at("git")] }] },
  ) => {
    const saving = asked(args);
    await alice.tab.until(() => !!alice.model().dialog);
    const { id, message } = alice.model().dialog;
    expect(message).toBe("Plan: git");
    expect(alice.mine()).toEqual([]);
    await alice.tab.act(dialogsView("alice"), "answer", { id, choice });
    return saving;
  };
  expect(await answer("cancel")).toEqual({ perspective: null });
  const { perspective } = await answer("save");
  await alice.tab.until(() => alice.mine().length === 1);
  const list = (await app.run(ListPerspectives, {})) as Json;
  expect(list.perspectives).toEqual([
    {
      perspective,
      title: "Trip",
      mine: true,
      shared: false,
      places: [{ title: "Plan", views: [at("git")] }],
    },
  ]);
  expect(list.views).toContainEqual({ command: at("git"), title: "git", tags: ["development"] });
  expect(list.views.map((v: Json) => v.command)).not.toContain(at("erase"));
  app.sleep();
});

test("what reaches other people's pages is checked, and nobody fills the store", async () => {
  const { app, page } = await open();
  const [bob, carol] = [await page("bob"), await page("carol")];
  const wishes = [null, { zone: "x" }, { zone: "main", width: -1, more: 1 }, { beside: "a" }];
  const group = { title: "Both", icon: "link", tabs: [at("notes")], takes: ["trash"] };
  const places = [
    // a tag that commands have which open no view
    { title: "Spy", views: [{ ...group, tabs: [] }], takes: ["trash", "appearance"] },
    {
      id: "desk",
      title: "Desk",
      views: [
        { command: at("git"), place: wishes },
        { ...group, place: { zone: "main" } },
      ],
    },
  ];
  await app.runAs("bob", SavePerspective, { title: "Desk", places, shared: true });
  await carol.tab.until(() => carol.mine().length === 1);
  const main = [{ zone: "main" }];
  expect(carol.mine()[0]?.places.map(({ views }) => views)).toEqual([
    [],
    [
      { command: at("git"), place: main },
      { ...group, place: main },
    ],
  ]);

  // an application's perspective is nobody's own
  for (const args of [{ perspective: "org.example.app" }, { perspective: "org.example.app/x" }])
    await expect(
      app.runAs("carol", SavePerspective, { title: "Mine", places, ...args }),
    ).rejects.toMatchObject({ code: expect.stringContaining("no-such-perspective") });
  const much = Object.fromEntries(
    Array.from({ length: 2000 }, (_, i) => [`x/${i}-`.repeat(8), []]),
  );
  await expect(
    app.runAs("carol", PlaceViews, { perspective: "p", views: much }),
  ).rejects.toMatchObject({ code: expect.stringContaining("too-many") });

  // one move after another: both stand
  await app.runAs("carol", PlaceViews, { perspective: "p", views: { [at("git")]: [] } });
  await app.runAs("carol", PlaceViews, { perspective: "p", views: { [at("notes")]: ["desk"] } });
  await carol.tab.until(() => Object.keys(carol.model().placed.p ?? {}).length === 2);

  // while the agent's question stands, its maker stops sharing it
  const [{ id } = { id: "" }] = bob.mine();
  const args = { perspective: id, title: "Desk", places: [{ title: "New", views: [at("git")] }] };
  const saving = app.runAs("bob", Propose, { args });
  await bob.tab.until(() => !!bob.model().dialog);
  await app.runAs("bob", SharePerspective, { perspective: id, shared: false, confirm: false });
  await bob.tab.act(dialogsView("bob"), "answer", { id: bob.model().dialog.id, choice: "save" });
  await saving;
  await bob.tab.until(() => bob.mine()[0]?.places.length === 1);
  expect(bob.mine()[0]?.shared).toBe(false);
  app.sleep();
});
