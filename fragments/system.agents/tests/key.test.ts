// The model's key on the screen (#919): the status says what is missing, the settings have a row
// for the key, and the command without a key asks its person for it.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import {
  dialogsView,
  SetSetting,
  ShowSettings,
  ShowWorkbench,
} from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";

const agents = await fragmentPackage(new URL("..", import.meta.url));
const l10n = await fragmentPackage(new URL("../../system.l10n/", import.meta.url));
const workbench = await fragmentPackage(new URL("../../system.workbench/", import.meta.url));

test("what is missing is said, and a dialog asks for the key", async () => {
  const app = await testApplication([l10n, workbench, agents], { owner: "alice" });
  expect(await app.run(api.GetAgentsStatus)).toMatchObject({ needs: "model" });
  for (const [key, value] of [
    ["provider", "anthropic"],
    ["model", "m"],
  ])
    await app.run(SetSetting, { key: `${api.ID}/${key}`, value, scope: "user" });
  expect(await app.run(api.GetAgentsStatus)).toMatchObject({ configured: false, needs: "key" });

  const tab = new Subscriber("alice", await app.connect());
  await app.run(ShowWorkbench);
  const { surfaceId } = await app.run(ShowSettings, { group: api.MODEL_SETTINGS });
  await tab.until(() => tab.model(surfaceId)?.groups);
  const settings = tab
    .model(surfaceId)
    .settings.filter((s: { group: string }) => s.group === api.MODEL_SETTINGS);
  expect(settings).toHaveLength(5);
  expect(settings.every((s: { scope?: string }) => s.scope === "user")).toBe(true);
  // the group shows the key's row
  await tab.until(() => tab.model(api.MODEL_KEY_TYPE)?.state);
  expect(tab.model(api.MODEL_KEY_TYPE)).toMatchObject({
    name: "Key",
    state: "Missing: the agents cannot answer without it.",
    set: "Set Key…",
  });
  const setting = tab.act(api.MODEL_KEY_TYPE, "set");
  const dialog = () => tab.model(dialogsView("alice"))?.dialog;
  await tab.until(() => dialog());
  expect(dialog()).toMatchObject({
    title: "Key of the Agents' Model",
    inputs: [{ name: "key", type: "password", required: true }],
  });
  await tab.act(dialogsView("alice"), "answer", { id: dialog().id, choice: "cancel", values: {} });
  expect(await setting).toEqual({ ok: true });
  expect(await app.run(api.GetAgentsStatus)).toMatchObject({ needs: "key" });
}, 60_000);

test("the key is forgotten only once its owner says so", async () => {
  const app = await testApplication([l10n, workbench, agents], { owner: "alice" });
  const tab = new Subscriber("alice", await app.connect());
  await app.run(ShowWorkbench);
  const dialog = () => tab.model(dialogsView("alice"))?.dialog;
  const forgetting = app.run(api.ClearProviderKey, {});
  await tab.until(() => dialog());
  expect(dialog().message).toMatch(/cannot be undone/);
  await tab.act(dialogsView("alice"), "answer", { id: dialog().id, choice: "cancel", values: {} });
  expect(await forgetting).toEqual({ ok: false });
});
