// The l10n fragment's logic without a runtime: a sidecar's texts count as its main fragment's own
// (a pack only fills gaps), an asset in a language is its sidecar's file, and a locale's chain.

import {
  type AnyFragment,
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
