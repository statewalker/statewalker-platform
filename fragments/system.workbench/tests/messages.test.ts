// An application rewords the chrome (statewalker/statewalker-root#916; ADR rtl-and-white-labelling,
// decision 6): its `messages` reach the page's texts on the workbench view, in the user's language;
// one that would reword a protected text (the vault's) is refused before any runtime runs.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import { expect, test } from "vitest";
import { ShowWorkbench, WORKBENCH_VIEW } from "../src/api.js";
import workbench from "../src/index.js";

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
