// Sidecars: a fragment's languages shipped as fragments of their own (`<id>.<locale>`). Their texts
// count as the main fragment's (a language pack only fills gaps), and a runtime loads the
// sidecars of its fragments without naming them, dropping one when the overlay excludes it.

import { beforeEach, expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";
import { notesApp } from "../apps/notes.ts";
import { EXPLORER } from "../fragments/explorer/api.ts";
import { IMAGE } from "../fragments/image/api.ts";
import { translator } from "../fragments/l10n/l10n.ts";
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
  expect(fr.id).toBe("com.example.chat.fr");
  const t = translator(bundlesOf(chat, pack, fr), CHAT, "fr-CA");
  expect(t("send", "Send")).toBe("Envoyer");
  expect(t("clear", "Clear")).toBe("Effacer"); // the pack fills what the sidecar does not have
  expect(t("close", "Close")).toBe("Close"); // nobody has it: the inline English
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
    expect.arrayContaining([`${EXPLORER}.de`, `${EXPLORER}.fr`, `${EXPLORER}.ru`]),
  );
  expect(await sidecars()).not.toContain(`${IMAGE}.fr`); // the notes app has no images
  await rt("install", IMAGE);
  expect(await sidecars()).toContain(`${IMAGE}.fr`);

  await rt("remove", `${EXPLORER}.fr`);
  expect(await sidecars()).not.toContain(`${EXPLORER}.fr`);
  expect(await sidecars()).toContain(`${EXPLORER}.de`);
  await rt("install", `${EXPLORER}.fr`);
  expect(await sidecars()).toContain(`${EXPLORER}.fr`);
  // taken back as a sidecar, not as an added fragment
  expect(((await rt("describe")) as { fragments: string[] }).fragments).not.toContain(
    `${EXPLORER}.fr`,
  );
});
