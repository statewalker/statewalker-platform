// An application rewords the chrome (statewalker/statewalker-root#916; ADR rtl-and-white-labelling,
// decision 6): its `messages` reach the page's texts on the workbench view, in the user's language;
// one that would reword a protected text (the vault's) is refused before any runtime runs.

import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { defineFragment, menu } from "@statewalker/core.sdk";
import l10n from "@statewalker/system.l10n";
import { expect, test } from "vitest";
import {
  APPEARANCE_VIEW,
  ChoosePerspective,
  dialogsView,
  PageTabs,
  SETTINGS_VIEW,
  SetSetting,
  ShowSettings,
  ShowWorkbench,
  STARTBAR,
  STYLE_SETTING,
  THEME_SETTING,
  ToggleTheme,
  WORKBENCH_VIEW,
} from "../src/api.js";
import workbench from "../src/index.js";
import texts from "../src/l10n/index.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
type Json = any;

test("an application's messages reword the page's texts, in the user's language", async () => {
  const app = await testApplication([workbench, l10n], {
    settings: { "system.l10n/locale": "de" },
    messages: {
      en: { "system.workbench": { "page.host.browser": "In this tab" } },
      de: { "system.workbench": { "page.host.browser": "In diesem Tab" } },
    },
  });
  const tab = new Subscriber("tab", await app.connect());
  await app.run(ShowWorkbench);
  await tab.until(() => (tab.model(WORKBENCH_VIEW) as Json)?.texts);
  expect((tab.model(WORKBENCH_VIEW) as Json).texts["page.host.browser"]).toBe("In diesem Tab");
  app.sleep();
});

test("an application that would reword the vault's texts is refused", async () => {
  await expect(
    testApplication([workbench, l10n], {
      messages: { en: { "system.workbench": { "page.vault.unlockTitle": "Open sesame" } } },
    }),
  ).rejects.toThrow(/is protected/);
});

test("the bar's menus come with their groups; the menu `commands` is not one of the bar's", async () => {
  const app = await testApplication(
    [
      workbench,
      texts,
      l10n,
      defineFragment({
        id: "test.menus",
        contributes: [
          menu(ShowWorkbench, { menu: "commands", title: "Only in the list" }),
          menu(ShowWorkbench, { menu: "view", title: "Shared", group: "sharing" }),
        ],
      }),
    ],
    { settings: { "system.l10n/locale": "fr" } },
  );
  const tab = new Subscriber("tab", await app.connect());
  await app.run(ShowWorkbench);
  await tab.until(() => (tab.model(WORKBENCH_VIEW) as Json)?.menus);
  const { bar, commands } = (tab.model(WORKBENCH_VIEW) as Json).menus;
  expect(bar.map((m: Json) => m.id)).toEqual(["file", "view"]);
  expect(commands.map((m: Json) => m.title)).toEqual(["Only in the list"]);
  const view = bar.find((m: Json) => m.id === "view");
  expect(view.items.find((m: Json) => m.title === "Shared").group).toBe("sharing");
  expect(view.groups.find((g: Json) => g.id === "sharing").title).toBe("Partage");
  app.sleep();
});

test("what one starts with is told apart from the menus, as the icon bar's items are", async () => {
  const starts = defineFragment({
    id: "test.start",
    contributes: [menu(ShowWorkbench, { menu: STARTBAR, title: "New Thing", icon: "square-pen" })],
  });
  const app = await testApplication([workbench, l10n, starts]);
  const tab = new Subscriber("tab", await app.connect());
  await app.run(ShowWorkbench);
  await tab.until(() => (tab.model(WORKBENCH_VIEW) as Json)?.menus);
  const { menus } = tab.model(WORKBENCH_VIEW) as Json;
  expect(menus.start).toMatchObject([{ title: "New Thing", icon: "square-pen" }]);
  expect(menus.context.map((m: Json) => m.title)).not.toContain("New Thing");
  app.sleep();
});

test("a member's look is their own: the owner's profile, or kept here for any other", async () => {
  const app = await testApplication([workbench, l10n], { owner: "alice" });
  await app.call("share", "bob", "editor");
  await app.call("share", "carol", "viewer");
  const page = async (user: string) => {
    const tab = new Subscriber(user, await app.connect(user));
    await app.runAs(user, PageTabs, { page: user, open: [] });
    const own = () => (tab.model(dialogsView(user)) as Json) ?? {};
    await tab.until(() => !!own().look);
    return { tab, look: () => own().look, chosen: () => own().chosen };
  };
  const [alice, bob, carol] = [await page("alice"), await page("bob"), await page("carol")];
  await app.run(ShowWorkbench);
  await app.run(ShowSettings);
  await carol.tab.until(() => !!carol.tab.model(APPEARANCE_VIEW));

  await app.run(ToggleTheme);
  await alice.tab.act(APPEARANCE_VIEW, "choose", { key: "style", value: "mono" });
  await alice.tab.until(() => alice.look().style === "mono" && alice.look().theme === "dark");
  // nobody else's, nor the workspace's
  expect(bob.look()).toEqual({ theme: "light", style: "", accent: "" });
  expect(alice.tab.model(WORKBENCH_VIEW)).toMatchObject({ theme: "light", style: "" });

  // at once, and one who only reads too
  await Promise.all([
    bob.tab.act(APPEARANCE_VIEW, "choose", { key: "style", value: "paper" }),
    app.runAs("carol", ToggleTheme),
    app.runAs("bob", SetSetting, { key: THEME_SETTING, value: "system", scope: "user" }),
  ]);
  await bob.tab.until(() => bob.chosen().theme === "system" && bob.chosen().style === "paper");
  await carol.tab.until(() => carol.look().theme === "dark");
  expect(bob.look()).toEqual({ theme: "system", style: "paper", accent: "" });
  expect(alice.chosen()).toEqual({ theme: "dark", style: "mono" });

  // what the workspace has is for those who chose nothing
  await app.run(SetSetting, { key: STYLE_SETTING, value: "aurora" });
  await carol.tab.until(() => carol.look().style === "aurora");
  expect(bob.look().style).toBe("paper");
  await bob.tab.act(APPEARANCE_VIEW, "choose", { key: "style", value: "" });
  await bob.tab.until(() => bob.look().style === "aurora");
  // not one another's to change
  await expect(
    app.runAs("bob", SetSetting, { key: "system.workbench/members.looks", value: {} }),
  ).rejects.toThrow();
  // an export of the workspace names nobody
  const { settings } = (await app.call("exportRuntime")) as Json;
  expect(settings.workspace).toEqual({ [STYLE_SETTING]: "aurora" });
  // one who is no member any more is forgotten with the next choice
  await app.call("share", "carol", null);
  await app.runAs("bob", ToggleTheme);
  await app.call("share", "carol", "viewer");
  const again = await page("carol");
  expect(again.chosen()).toEqual({});
  app.sleep();
});

test("the perspective a member chose is theirs, on every page of theirs", async () => {
  const app = await testApplication([workbench, l10n], { owner: "alice" });
  await app.call("share", "bob", "viewer");
  const page = async (user: string) => {
    const tab = new Subscriber(user, await app.connect(user));
    await app.runAs(user, PageTabs, { page: user, open: [] });
    const own = () => (tab.model(dialogsView(user)) as Json)?.perspective;
    await tab.until(() => own() !== undefined);
    return { tab, own };
  };
  const [alice, bob] = [await page("alice"), await page("bob")];
  expect([alice.own(), bob.own()]).toEqual([null, null]);
  // at once, and one who only reads too
  await Promise.all([
    app.run(ChoosePerspective, { perspective: "org.example.home" }),
    app.runAs("bob", ChoosePerspective, { perspective: "org.example.work" }),
  ]);
  await alice.tab.until(() => alice.own() === "org.example.home");
  await bob.tab.until(() => bob.own() === "org.example.work");
  await expect(
    app.run(SetSetting, { key: "system.workbench/members.perspectives", value: {} }),
  ).rejects.toThrow();
  // an export of the workspace names nobody
  expect(((await app.call("exportRuntime")) as Json).settings.workspace).toEqual({});
  app.sleep();
});

test("a person's own style and accent are settings of theirs, told to every page of theirs", async () => {
  const app = await testApplication([workbench, l10n]);
  const tab = new Subscriber("tab", await app.connect());
  const model = () => (tab.model(dialogsView("test")) as Json)?.look ?? {};
  await app.run(PageTabs, { page: "tab", open: [] });
  await app.run(ShowWorkbench);
  await app.run(ShowSettings);
  await tab.until(() => model().style === "" && !!tab.model(APPEARANCE_VIEW));
  await tab.act(APPEARANCE_VIEW, "choose", { key: "style", value: "mono" });
  await tab.act(APPEARANCE_VIEW, "choose", { key: "accent", value: "#6d3fd0" });
  await tab.until(() => model().style === "mono" && model().accent === "#6d3fd0");
  await tab.act(APPEARANCE_VIEW, "choose", { key: "style", value: "" });
  await tab.act(APPEARANCE_VIEW, "choose", { key: "theme", value: "dark" }); // none of its settings
  await tab.until(() => model().style === "");
  expect(model()).toMatchObject({ accent: "#6d3fd0", theme: "light" });
  // the views of the settings' groups close with them: no page is left with them as tabs
  const { settingsViews } = tab.model(WORKBENCH_VIEW) as Json;
  expect(settingsViews).toContain(APPEARANCE_VIEW);
  await tab.act(SETTINGS_VIEW, "leave", {});
  await tab.until(() => !tab.model(SETTINGS_VIEW) && !tab.model(APPEARANCE_VIEW));
  app.sleep();
});
