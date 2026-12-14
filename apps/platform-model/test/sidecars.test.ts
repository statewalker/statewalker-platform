// Sidecars: a fragment's languages shipped as fragments of their own (`<id>.<locale>`). Their texts
// count as the main fragment's (a language pack only fills gaps), and a runtime loads the
// sidecars of its fragments without naming them, dropping one when the overlay excludes it.

import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { beforeEach, expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";
import { notesApp } from "../apps/notes.ts";
import { ID as IMAGE } from "../fragments/org.statewalker.image/api.ts";
import { ID as EXPLORER } from "../fragments/system.explorer/api.ts";
import { assetUrl, translator } from "../fragments/system.l10n/l10n.ts";
import { localHost } from "../src/hosts/local-host.ts";
import {
  type AnyFragment,
  contribute,
  defineFragment,
  defineSidecar,
  messages,
} from "../src/model/fragment.ts";
import { Registry } from "../src/model/registry.ts";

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

test("every fragment's declared assets are in its folder, and nothing else is", async () => {
  const { copyAssets, root } = await import("../scripts/build.ts");
  const out = mkdtempSync(`${tmpdir()}/assets-`);
  for (const folder of readdirSync(`${root}fragments`)) {
    const f = (await import(`../fragments/${folder}/index.ts`)).default as AnyFragment;
    expect(() =>
      copyAssets(`${root}fragments/${folder}/assets`, f, `${out}/${f.id}`),
    ).not.toThrow();
  }
  expect(readdirSync(`${out}/system.workbench.l10n-fr`)).toEqual(["language.svg"]);
});

let rt: (method: string, ...args: unknown[]) => Promise<unknown>;
const sidecars = async () => ((await rt("describe")) as { sidecars: string[] }).sidecars;

beforeEach(async () => {
  const h = localHost(catalog);
  rt = (method, ...args) => h.api("runtime", "alice/notes", method, ...args);
  await rt("create", { id: "alice/notes", owner: "alice", application: notesApp.id });
});

test("a runtime has the sidecars of its fragments, and drops or takes one back", async () => {
  expect(await sidecars()).toEqual(
    expect.arrayContaining([`${EXPLORER}.l10n-de`, `${EXPLORER}.l10n-fr`, `${EXPLORER}.l10n-ru`]),
  );
  expect(await sidecars()).not.toContain(`${IMAGE}.l10n-fr`); // the notes app has no images
  await rt("install", IMAGE);
  expect(await sidecars()).toContain(`${IMAGE}.l10n-fr`);

  await rt("remove", `${EXPLORER}.l10n-fr`);
  expect(await sidecars()).not.toContain(`${EXPLORER}.l10n-fr`);
  expect(await sidecars()).toContain(`${EXPLORER}.l10n-de`);
  await rt("install", `${EXPLORER}.l10n-fr`);
  expect(await sidecars()).toContain(`${EXPLORER}.l10n-fr`);
  // taken back as a sidecar, not as an added fragment
  expect(((await rt("describe")) as { fragments: string[] }).fragments).not.toContain(
    `${EXPLORER}.l10n-fr`,
  );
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

test("two sidecars of one kind for the same host and locale are refused", () => {
  const chat = defineFragment({ id: CHAT, version: "1.0.0" });
  const fr = defineSidecar({ of: CHAT, locale: "fr", messages: { send: "Envoyer" } });
  const again = { ...defineSidecar({ of: CHAT, locale: "fr", messages: {} }), version: "2.0.0" };
  expect(() => bundlesOf(chat, fr, again)).toThrow(
    'Fragment "com.example.chat.l10n-fr": the texts of "com.example.chat" in "fr" are already given by "com.example.chat.l10n-fr"',
  );
});

test("a sidecar declares no keys of its own, only its host's texts", () => {
  const bad = {
    ...defineSidecar({ of: CHAT, locale: "fr", messages: {} }),
    contributes: () => [messages("fr", { x: "y" }, "com.example.other")],
  };
  expect(() => bundlesOf(bad)).toThrow(
    'Fragment "com.example.chat.l10n-fr": a sidecar gives only the texts of "com.example.chat", not of "com.example.other"',
  );
});

test("a regional sidecar's id is lowercase; its texts still resolve for the region", () => {
  const chat = defineFragment({ id: CHAT, version: "1.0.0" });
  const br = defineSidecar({ of: CHAT, locale: "pt-BR", messages: { send: "Enviar" } });
  expect(br.id).toBe("com.example.chat.l10n-pt-br");
  expect(br.locale).toBe("pt-BR");
  expect(translator(bundlesOf(chat, br), CHAT, "pt-BR")("send", "Send")).toBe("Enviar");
});
