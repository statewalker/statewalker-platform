// An application's messages (statewalker/statewalker-root#916; ADR rtl-and-white-labelling,
// decision 6): an application may reword the chrome's texts (the `system.*` fragments'), as the
// highest-ranked bundles; it may not reword another fragment's texts or a protected text (the
// vault's, consent, access and permissions), and a catalog holding such an application is refused.

import { expect, test } from "vitest";
import { type Application, applicationBundles, isProtectedKey, newCatalog } from "../src/index.js";

const app = (messages: Application["messages"]): Application => ({
  id: "com.example.app",
  version: "1.0.0",
  fragments: [],
  messages,
});

test("an application's messages are bundles of the chrome's namespaces, above every other", () => {
  const bundles = applicationBundles(
    app({
      en: { "system.workbench": { "page.host.browser": "in this tab" } },
      de: { "system.workbench": { "page.host.browser": "in diesem Tab" } },
    }),
  );
  expect(bundles).toEqual([
    {
      locale: "en",
      namespace: "system.workbench",
      source: "com.example.app",
      owner: true,
      rank: 3,
      application: true,
      messages: { "page.host.browser": "in this tab" },
    },
    expect.objectContaining({ locale: "de", messages: { "page.host.browser": "in diesem Tab" } }),
  ]);
  expect(applicationBundles(app(undefined))).toEqual([]);
});

test("the vault's, consent, access and permission texts are protected", () => {
  for (const key of [
    "page.vault.unlockTitle",
    "page.vault.password",
    "consent.title",
    "settings.consent.choices.block",
    "page.access.denied",
    "page.permission.ask",
    "permissions.title",
    "page.menu.grantAgain",
    // a word inside a segment counts too (gate pass 1, H1)
    "page.menu.lockVault",
    "explorer.grant",
    "grant.missing",
  ])
    expect(isProtectedKey(key), key).toBe(true);
  for (const key of ["page.host.browser", "menus.file.title", "page.settings.title"])
    expect(isProtectedKey(key), key).toBe(false);
});

test("an application may not reword a protected text, nor a fragment's that is not the chrome's", () => {
  expect(() =>
    applicationBundles(app({ en: { "system.workbench": { "page.vault.unlockTitle": "Open" } } })),
  ).toThrow(/"page\.vault\.unlockTitle" of "system\.workbench" is protected/);
  expect(() =>
    applicationBundles(app({ en: { "org.statewalker.hello": { greet: "Wave" } } })),
  ).toThrow(/only the chrome's texts \(system\.\*\), not "org\.statewalker\.hello"/);
  expect(() =>
    newCatalog([app({ fr: { "system.workbench": { "page.vault.create": "Faire" } } })], []),
  ).toThrow(/is protected/);
});
