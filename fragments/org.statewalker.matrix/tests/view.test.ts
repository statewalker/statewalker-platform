// The Matrix view on the Node host: Show opens one view per runtime with the addresses of its
// settings (here the ones `pnpm matrix node` prints), and Retry (its `refresh` action) takes
// a setting changed since and asks again.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { DEFAULT_CLIENT, DEFAULT_HOMESERVER, ID, ShowMatrix } from "../src/api.js";

const matrix = await fragmentPackage(new URL("..", import.meta.url));

test("the view frames the client pointed at the homeserver; Retry takes a changed setting", async () => {
  const app = await testApplication([l10n, workbench, matrix], { owner: "alice" });
  await app.run(SetSetting, { key: `${ID}/client`, value: DEFAULT_CLIENT });
  await app.run(SetSetting, { key: `${ID}/homeserver`, value: DEFAULT_HOMESERVER });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await app.run(ShowMatrix);
  expect(surfaceId).toBe("matrix");
  await tab.until(() => tab.model(surfaceId)?.labels);
  const m = tab.model(surfaceId);
  expect(m.title).toBe("Matrix");
  expect(m.client).toBe("http://localhost:5173/__cellb/client.html");
  expect(m.homeserver).toBe("http://127.0.0.1:8008");
  expect(m.frame).toBe(
    "http://localhost:5173/__cellb/client.html?hs=http%3A%2F%2F127.0.0.1%3A8008",
  );
  expect(m.command).toBe("pnpm matrix node");
  expect(m.labels.down).toBe("No Matrix server answers at {homeserver}.");
  expect(m.checks).toBe(0);

  await app.run(SetSetting, { key: "org.statewalker.matrix/homeserver", value: "" });
  expect(await tab.act(surfaceId, "refresh")).toEqual({ ok: true });
  await tab.until(() => tab.model(surfaceId).checks === 1);
  expect(tab.model(surfaceId).homeserver).toBe("");
  expect(tab.model(surfaceId).frame).toBe("http://localhost:5173/__cellb/client.html");
}, 60_000);

test("its texts in French, from the sidecar", async () => {
  const texts = (await import("../src/l10n/index.js")).default;
  const app = await testApplication([l10n, workbench, matrix, texts], {
    owner: "alice",
    settings: { "system.l10n/locale": "fr" },
  });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await app.run(ShowMatrix);
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(tab.model(surfaceId).labels.retry).toBe("Réessayer");
}, 60_000);
