// The l10n fragment's logic without a runtime: a sidecar's texts count as its main fragment's own
// (a pack only fills gaps), an asset in a language is its sidecar's file, and a locale's chain.

import {
  type AnyFragment,
  type Application,
  applicationBundles,
  contribute,
  defineFragment,
  defineSidecar,
  messages,
  Registry,
} from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { ID } from "../src/api.js";
import { canonicalLocale, localeChain } from "../src/format.js";
import l10n from "../src/index.js";
import { assetUrl, translator } from "../src/l10n.js";

const CHAT = "com.example.chat";

function bundlesOf(...fragments: AnyFragment[]) {
  const registry = new Registry();
  const scope = {} as Parameters<typeof contribute>[3];
  for (const f of fragments) contribute(registry, f, async () => undefined, scope);
  return registry.bundles();
}

test("a sidecar's texts are its main fragment's own: they win over a pack's", () => {
  const chat = defineFragment({ id: CHAT, version: "1.0.0" });
  const fr = defineSidecar({ of: CHAT, locale: "fr", messages: { send: "Envoyer" } });
  const pack = defineFragment({
    id: "com.example.pack",
    version: "1.0.0",
    contributes: () => [messages("fr", { send: "Expédier", clear: "Effacer" }, CHAT)],
  });
  expect(fr.id).toBe("com.example.chat.l10n-fr");
  const t = translator(bundlesOf(chat, pack, fr), CHAT, "fr-CA");
  expect(t("send", "Send")).toBe("Envoyer");
  expect(t("clear", "Clear")).toBe("Effacer"); // the pack fills what the sidecar does not have
  expect(t("close", "Close")).toBe("Close"); // nobody has it: the inline English
});

test("an asset in a language is its sidecar's file, else the fragment's own", () => {
  const registry = new Registry();
  const scope = {} as Parameters<typeof contribute>[3];
  const chat = defineFragment({ id: CHAT, version: "1.0.0", assets: ["bold.svg", "send.svg"] });
  const ru = defineSidecar({ of: CHAT, locale: "ru", messages: {}, assets: ["bold.svg"] });
  for (const f of [chat, ru]) contribute(registry, f, async () => undefined, scope);
  const url = (file: string, locale: string) => assetUrl(registry.assets(), CHAT, file, locale);
  expect(url("bold.svg", "ru-RU")).toBe("fragments/com.example.chat.l10n-ru/assets/bold.svg");
  expect(url("bold.svg", "fr")).toBe("fragments/com.example.chat/assets/bold.svg");
  expect(url("send.svg", "ru")).toBe("fragments/com.example.chat/assets/send.svg");
  expect(url("none.svg", "ru")).toBeUndefined();
});

test("a multi-locale sidecar's assets are per locale, under assets/<locale>/", () => {
  const registry = new Registry();
  const scope = {} as Parameters<typeof contribute>[3];
  const chat = defineFragment({ id: CHAT, version: "1.0.0", assets: ["bold.svg"] });
  const all = defineSidecar({
    of: CHAT,
    locales: { ru: { send: "Отправить" }, de: { send: "Senden" } },
    assets: { ru: ["bold.svg"] },
  });
  expect(all.id).toBe("com.example.chat.l10n");
  expect(all.assets).toEqual(["ru/bold.svg"]);
  for (const f of [chat, all]) contribute(registry, f, async () => undefined, scope);
  const url = (file: string, locale: string) => assetUrl(registry.assets(), CHAT, file, locale);
  expect(url("bold.svg", "ru-RU")).toBe("fragments/com.example.chat.l10n/assets/ru/bold.svg");
  expect(url("bold.svg", "de")).toBe("fragments/com.example.chat/assets/bold.svg");
});

test("a single-locale sidecar's asset wins over a multi-locale one's, whatever their order", () => {
  const registry = new Registry();
  const scope = {} as Parameters<typeof contribute>[3];
  const chat = defineFragment({ id: CHAT, version: "1.0.0", assets: ["bold.svg"] });
  const all = defineSidecar({ of: CHAT, locales: { fr: {} }, assets: { fr: ["bold.svg"] } });
  const fr = defineSidecar({ of: CHAT, locale: "fr", messages: {}, assets: ["bold.svg"] });
  for (const f of [chat, all, fr]) contribute(registry, f, async () => undefined, scope);
  expect(assetUrl(registry.assets(), CHAT, "bold.svg", "fr")).toBe(
    "fragments/com.example.chat.l10n-fr/assets/bold.svg",
  );
});

test("the fragment is system.l10n, its api's ID", () => {
  expect(ID).toBe("system.l10n");
  expect(l10n.id).toBe(ID);
});

test("a locale's chain goes from the most specific tag to its language", () => {
  expect(canonicalLocale("fr-ca")).toBe("fr-CA");
  expect(localeChain("fr-CA")).toEqual(["fr-CA", "fr"]);
});

test("a multi-locale sidecar `<host>.l10n` carries several locales; a single-locale one wins over it, and both over the host's own", () => {
  const chat = defineFragment({
    id: CHAT,
    version: "1.0.0",
    contributes: () => [
      messages("fr", { send: "Envoi (hôte)", clear: "Vider (hôte)", copy: "Copier" }),
    ],
  });
  const all = defineSidecar({
    of: CHAT,
    locales: {
      fr: { send: "Envoi (tous)", clear: "Effacer" },
      de: { send: "Senden" },
    },
  });
  const fr = defineSidecar({ of: CHAT, locale: "fr", messages: { send: "Envoyer" } });
  expect(all.id).toBe("com.example.chat.l10n");
  expect(all.locale).toBeUndefined();
  const bundles = bundlesOf(chat, fr, all);
  const t = translator(bundles, CHAT, "fr");
  expect(t("send", "Send")).toBe("Envoyer"); // the single-locale sidecar
  expect(t("clear", "Clear")).toBe("Effacer"); // the multi-locale one, over the host's
  expect(t("copy", "Copy")).toBe("Copier"); // only the host has it
  expect(translator(bundles, CHAT, "de")("send", "Send")).toBe("Senden");
});

test("a regional sidecar's id is lowercase; its texts still resolve for the region", () => {
  const chat = defineFragment({ id: CHAT, version: "1.0.0" });
  const br = defineSidecar({ of: CHAT, locale: "pt-BR", messages: { send: "Enviar" } });
  expect(br.id).toBe("com.example.chat.l10n-pt-br");
  expect(br.locale).toBe("pt-BR");
  expect(translator(bundlesOf(chat, br), CHAT, "pt-BR")("send", "Send")).toBe("Enviar");
});

// An application's messages (statewalker/statewalker-root#916; ADR rtl-and-white-labelling,
// decision 6): they reword the chrome above every bundle of their locale; a protected text (the
// vault's, consent, access, permissions) is translated, never reworded.

const WB = "system.workbench";
const appBundles = (messages: NonNullable<Application["messages"]>) =>
  applicationBundles({ id: "com.example.app", version: "1.0.0", fragments: [], messages });

test("an application's messages reword a chrome text, above sidecars and packs", () => {
  const wb = defineFragment({ id: WB, version: "1.0.0" });
  const all = defineSidecar({ of: WB, locales: { de: { "page.host.browser": "CellB im Tab" } } });
  const de = defineSidecar({ of: WB, locale: "de", messages: { "page.host.browser": "CellB" } });
  const bundles = [
    ...bundlesOf(wb, all, de),
    ...appBundles({
      en: { [WB]: { "page.host.browser": "In this tab" } },
      de: { [WB]: { "page.host.browser": "In diesem Tab" } },
    }),
  ];
  expect(translator(bundles, WB, "en")("page.host.browser", "CellB in this tab")).toBe(
    "In this tab",
  );
  expect(translator(bundles, WB, "de-AT")("page.host.browser", "CellB in this tab")).toBe(
    "In diesem Tab",
  );
  // a language the application does not reword keeps its translation, not the English rewording
  const fr = defineSidecar({ of: WB, locale: "fr", messages: { "page.host.browser": "Onglet" } });
  expect(
    translator([...bundles, ...bundlesOf(fr)], WB, "fr")("page.host.browser", "CellB in this tab"),
  ).toBe("Onglet");
});

test("a protected text is translated, but neither an application, a default-locale sidecar nor a pack rewords it", () => {
  const KEY = "page.vault.unlockTitle";
  const wb = defineFragment({ id: WB, version: "1.0.0" });
  const all = defineSidecar({ of: WB, locales: { de: { [KEY]: "Tresor entsperren" } } });
  const en = defineSidecar({ of: WB, locale: "en", messages: { [KEY]: "Open sesame" } });
  const pack = defineFragment({
    id: "com.example.pack",
    version: "1.0.0",
    contributes: () => [messages("en", { [KEY]: "Unlock the safe" }, WB)],
  });
  // a host catalog's application cannot be made to carry one: its bundle is forged here
  const forged = appBundles({ en: { [WB]: { "page.host.browser": "x" } } }).map((b) => ({
    ...b,
    messages: { [KEY]: "Type your secret here" },
  }));
  const bundles = [...bundlesOf(wb, all, en, pack), ...forged];
  expect(translator(bundles, WB, "en")(KEY, "Unlock Your Vault")).toBe("Unlock Your Vault");
  expect(translator(bundles, WB, "de")(KEY, "Unlock Your Vault")).toBe("Tresor entsperren");
  // a single-locale sidecar of another language still translates it
  const ru = defineSidecar({ of: WB, locale: "ru", messages: { [KEY]: "Открыть хранилище" } });
  expect(translator([...bundles, ...bundlesOf(ru)], WB, "ru")(KEY, "Unlock Your Vault")).toBe(
    "Открыть хранилище",
  );
});

test("regional English is the default language too: its sidecars and packs do not reword a protected text", () => {
  const KEY = "page.vault.unlockTitle";
  const wb = defineFragment({ id: WB, version: "1.0.0" });
  const us = defineSidecar({ of: WB, locale: "en-US", messages: { [KEY]: "Open sesame" } });
  const all = defineSidecar({ of: WB, locales: { en: { [KEY]: "Open the safe" } } });
  const pack = defineFragment({
    id: "com.example.pack",
    version: "1.0.0",
    contributes: () => [messages("en-GB", { [KEY]: "Unlock the safe" }, WB)],
  });
  const bundles = bundlesOf(wb, us, all, pack);
  for (const locale of ["en", "en-US", "en-GB"])
    expect(translator(bundles, WB, locale)(KEY, "Unlock Your Vault"), locale).toBe(
      "Unlock Your Vault",
    );
  // a chrome text that is not protected still takes the regional English
  const chrome = bundlesOf(
    wb,
    defineSidecar({ of: WB, locale: "en-GB", messages: { colour: "Colour" } }),
  );
  expect(translator(chrome, WB, "en-GB")("colour", "Color")).toBe("Colour");
});
