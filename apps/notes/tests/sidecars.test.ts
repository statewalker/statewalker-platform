// Sidecars: a fragment's languages as a fragment of its own (`<id>.l10n`, every locale), shipped
// as its package's `./l10n` entry (statewalker/statewalker-root#951). Their texts
// count as the main fragment's (a language pack only fills gaps), and a runtime loads the
// sidecars of its fragments without naming them, dropping one when the overlay excludes it.

import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { localHost } from "@statewalker/core.host.node";
import {
  type AnyFragment,
  contribute,
  defineFragment,
  defineSidecar,
  messages,
  Registry,
} from "@statewalker/core.kernel";
import { ID as IMAGE } from "@statewalker/fragment.image/api";
import { ID as EXPLORER } from "@statewalker/system.explorer/api";
import explorerTexts from "@statewalker/system.explorer/l10n";
import { beforeEach, expect, test } from "vitest";
import { notesApp } from "../application.ts";
import { catalog } from "../catalog.ts";

const CHAT = "com.example.chat";

function bundlesOf(...fragments: AnyFragment[]) {
  const registry = new Registry();
  const scope = {} as Parameters<typeof contribute>[3];
  for (const f of fragments) contribute(registry, f, async () => undefined, scope);
  return registry.bundles();
}

test("every fragment's declared assets are in its folder, and nothing else is", async () => {
  const { catalogFragments } = await import("../scripts/build.ts");
  const { copyAssets } = await import("@statewalker/devkit.app-shell.node");
  const out = mkdtempSync(`${tmpdir()}/assets-`);
  for (const { folder, fragment: f } of catalogFragments())
    expect(() => copyAssets(`${folder}/assets`, f, `${out}/${f.id}`)).not.toThrow();
  expect(readdirSync(`${out}/system.workbench.l10n/fr`)).toEqual(["language.svg"]);
});

let rt: (method: string, ...args: unknown[]) => Promise<unknown>;
const sidecars = async () => ((await rt("describe")) as { sidecars: string[] }).sidecars;

beforeEach(async () => {
  const h = localHost(catalog);
  rt = (method, ...args) => h.api("runtime", "alice/notes", method, ...args);
  await rt("create", { id: "alice/notes", owner: "alice", application: notesApp.id });
});

test("a runtime has the sidecars of its fragments, and drops or takes one back", async () => {
  expect(await sidecars()).toContain(`${EXPLORER}.l10n`);
  expect(await sidecars()).not.toContain(`${IMAGE}.l10n`); // the notes app has no images
  await rt("install", IMAGE);
  expect(await sidecars()).toContain(`${IMAGE}.l10n`);

  await rt("remove", `${EXPLORER}.l10n`);
  expect(await sidecars()).not.toContain(`${EXPLORER}.l10n`);
  expect(await sidecars()).toContain(`${IMAGE}.l10n`);
  await rt("install", `${EXPLORER}.l10n`);
  expect(await sidecars()).toContain(`${EXPLORER}.l10n`);
  // taken back as a sidecar, not as an added fragment
  expect(((await rt("describe")) as { fragments: string[] }).fragments).not.toContain(
    `${EXPLORER}.l10n`,
  );
});

test("a sidecar from its host package's ./l10n entry is installed and removed on its own", async () => {
  // the entry's default export is the sidecar the catalog lists, under its own fragment id
  expect(explorerTexts.id).toBe(`${EXPLORER}.l10n`);
  expect(catalog.fragments.get(explorerTexts.id)).toBe(explorerTexts);

  await rt("remove", explorerTexts.id);
  expect(await sidecars()).not.toContain(explorerTexts.id);
  // its host stays: only the language pack left
  expect(((await rt("describe")) as { fragments: string[] }).fragments).toContain(EXPLORER);
  await rt("install", explorerTexts.id);
  expect(await sidecars()).toContain(explorerTexts.id);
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
