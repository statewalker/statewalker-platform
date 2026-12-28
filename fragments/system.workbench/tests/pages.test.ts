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
