// The sidecar org.statewalker.typescript.l10n is complete (statewalker/statewalker-root#860): every
// text of the fragment (its editor, its errors), in French, German and Russian. Read
// from its files: the sidecar depends on this fragment, not the other way round.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import * as api from "../src/api.js";

const SRC = join(import.meta.dirname, "..", "src");
const SIDECAR = join(import.meta.dirname, "..", "src", "l10n");
const asked = readdirSync(SRC)
  .filter((f) => f.endsWith(".ts"))
  .flatMap((f) => [...readFileSync(join(SRC, f), "utf8").matchAll(/\bt\(\s*"([^"]+)"/g)])
  .map((m) => m[1] as string);
// and each declared error's message, `error.<code>` (statewalker/statewalker-root#1010)
const errors = Object.values(api).flatMap((v) =>
  typeof v === "object" && v && "errors" in v ? Object.keys(v.errors ?? {}) : [],
);
// and what the settings dialog shows, the editor's name in "Editor for {types}" among it
const settings = [
  "settingsGroups.org.statewalker.typescript.title",
  "providers.org.statewalker.typescript/editor",
  ...["title", "description"].map((part) => `settings.package-types.${part}`),
];
const KEYS = [...new Set([...asked, ...errors.map((code) => `error.${code}`), ...settings])].sort();

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  expect(Object.keys(texts).sort()).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) expect(text.trim(), key).not.toBe("");
});
