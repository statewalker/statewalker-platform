// Sidecars: a fragment's languages shipped as fragments of their own (`<id>.<locale>`). Their texts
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
import { beforeEach, expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";
import { notesApp } from "../apps/notes.ts";
import { ID as IMAGE } from "../fragments/org.statewalker.image/api.ts";
import { ID as EXPLORER } from "../fragments/system.explorer/api.ts";

const CHAT = "com.example.chat";

function bundlesOf(...fragments: AnyFragment[]) {
  const registry = new Registry();
  const scope = {} as Parameters<typeof contribute>[3];
  for (const f of fragments) contribute(registry, f, async () => undefined, scope);
  return registry.bundles();
}

test("every fragment's declared assets are in its folder, and nothing else is", async () => {
  const { copyAssets, catalogFragments } = await import("../scripts/build.ts");
  const out = mkdtempSync(`${tmpdir()}/assets-`);
  for (const { folder, fragment: f } of catalogFragments())
    expect(() => copyAssets(`${folder}/assets`, f, `${out}/${f.id}`)).not.toThrow();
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
