// A dialog and the settings show on the page that asked for them, not on every device of the
// member: another page neither shows nor closes them.

import { Subscriber } from "@statewalker/core.host/testing";
import { expect, test } from "vitest";
import {
  dialogsView,
  PageTabs,
  SETTINGS_VIEW,
  SetLanguage,
  ShowSettings,
  ShowWorkbench,
  WORKBENCH_VIEW,
} from "../src/api.js";
import { start } from "./app.js";

const own = dialogsView("alice");

async function pages() {
  const app = await start();
  const desk = new Subscriber("desk", await app.connect("alice"));
  const tab = new Subscriber("phone", await app.connect("alice"));
  await app.run(ShowWorkbench);
  for (const page of [desk, tab]) await page.until(() => !!page.model(WORKBENCH_VIEW));
  const asks = (page: Subscriber, command: { id: string }) =>
    page.act(WORKBENCH_VIEW, "run", { command: command.id });
  return { app, desk, tab, asks };
}

test("a dialog shows on the page whose command asks, two pages each their own", async () => {
  const { app, desk, tab, asks } = await pages();
  await asks(desk, SetLanguage);
  await asks(tab, SetLanguage);
  await desk.until(() => Object.keys(desk.model(own)?.onPages ?? {}).length === 2);
  const { dialog, onPages } = desk.model(own);
  // a reader with no page answers the oldest
  expect(dialog.id).toBe(onPages.desk.id);
  expect(onPages[""]).toBeFalsy();
  expect(onPages.desk.title).toBe("Display Language");
  expect(onPages.desk.id).not.toBe(onPages.phone.id);
  // nobody else is asked
  expect(desk.model(WORKBENCH_VIEW).dialog).toBeFalsy();
  await desk.act(own, "answer", { id: onPages.desk.id, choice: "cancel" });
  await desk.until(() => !desk.model(own).onPages.desk);
  expect(desk.model(own).onPages.phone).toBeTruthy();
  // the page goes: what it was asked is asked on the others
  await app.runAs("alice", PageTabs, { page: "phone", open: [], leaving: true });
  await desk.until(() => !!desk.model(own).onPages[""]);
});

test("the settings open on the page that asks, and close there alone", async () => {
  const { app, desk, tab, asks } = await pages();
  const on = () => desk.model(SETTINGS_VIEW)?.on;
  await asks(desk, ShowSettings);
  await desk.until(() => on()?.length === 1);
  expect(on()).toEqual(["desk"]);
  await asks(tab, ShowSettings);
  await desk.until(() => on()?.length === 2);
  await desk.act(SETTINGS_VIEW, "leave", { page: "desk" });
  await desk.until(() => on()?.length === 1);
  expect(on()).toEqual(["phone"]);
  await tab.act(SETTINGS_VIEW, "leave", { page: "phone" });
  await desk.until(() => !desk.surfaces().includes(SETTINGS_VIEW));
  // asked for by no page: every page shows them
  await app.run(ShowSettings);
  await desk.until(() => !!desk.model(SETTINGS_VIEW)?.groups);
  expect(on()).toBeFalsy();
});

test("a page whose connection ends without a word: its dialog shows on the member's others", async () => {
  const app = await start();
  const desk = new Subscriber("desk", await app.connect("alice"));
  const port = await app.connect("alice");
  const phone = new Subscriber("phone", port);
  await app.run(ShowWorkbench);
  for (const page of [desk, phone]) await page.until(() => !!page.model(WORKBENCH_VIEW));
  await phone.act(WORKBENCH_VIEW, "run", { command: SetLanguage.id });
  await desk.until(() => !!desk.model(own)?.onPages?.phone);
  (port as unknown as MessagePort).close();
  await desk.until(() => !!desk.model(own).onPages[""]);
  expect(desk.model(own).onPages.phone).toBeFalsy();
});

test("a page that leaves with the settings open does not keep them open", async () => {
  const { app, desk, tab, asks } = await pages();
  await asks(desk, ShowSettings);
  await tab.until(() => !!tab.model(SETTINGS_VIEW));
  await app.runAs("alice", PageTabs, { page: "desk", open: [], leaving: true });
  await tab.until(() => !tab.surfaces().includes(SETTINGS_VIEW));
});

test("a group asked for is that opening's alone", async () => {
  const { app, desk, tab, asks } = await pages();
  await asks(tab, ShowSettings);
  await desk.act(WORKBENCH_VIEW, "run", { command: ShowSettings.id, args: { group: "general" } });
  await desk.until(() => desk.model(SETTINGS_VIEW)?.at?.group === "general");
  await desk.act(SETTINGS_VIEW, "leave", { page: "desk" });
  await tab.until(() => !tab.model(SETTINGS_VIEW)?.at);
  expect(tab.model(SETTINGS_VIEW).on).toEqual(["phone"]);
  await app.runAs("alice", PageTabs, { page: "phone", open: [], leaving: true });
});

test("the settings stay on show when the runtime restarts", async () => {
  const { app, desk, asks } = await pages();
  await asks(desk, ShowSettings);
  await desk.until(() => desk.model(SETTINGS_VIEW)?.on?.length === 1);
  app.sleep();
  desk.reconnect(await app.connect("alice"));
  await desk.until(() => desk.model(SETTINGS_VIEW)?.groups && !desk.model(SETTINGS_VIEW).on);
});
