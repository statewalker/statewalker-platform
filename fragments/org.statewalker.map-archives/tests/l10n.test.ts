// The sidecar org.statewalker.map-archives.l10n is complete: every text the fragment asks
// (`ctx.t("<key>", …)`) and the keys its contributions derive, in de, fr and ru.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import { LABELS } from "../src/labels.js";

const SRC = join(import.meta.dirname, "..", "src");
const SIDECAR = join(SRC, "l10n");
const asked = readdirSync(SRC)
  .filter((f) => f.endsWith(".ts"))
  .flatMap((f) => [...readFileSync(join(SRC, f), "utf8").matchAll(/\bt\(\s*"([^"]+)"/g)])
  .map((m) => m[1] as string);
const errors = Object.values(api).flatMap((token) =>
  typeof token === "object" && "errors" in token
    ? Object.keys(token.errors ?? {}).map((code) => `error.${code}`)
    : [],
);
const KEYS = [
  ...new Set([
    ...asked,
    ...errors,
    ...Object.keys(LABELS).map((key) => `view.${key}`),
    "views.base-maps",
    `menus.view.${api.ShowBaseMaps.id}`,
    `settingsGroups.${api.SETTINGS}.title`,
    ...[api.SOURCE, api.ASSETS, api.HEIGHTS].flatMap((key) =>
      ["title", "description"].map((part) => `settings.${key}.${part}`),
    ),
    ...["title", "text", "keywords"].map((key) => `help.base-maps.${key}`),
  ]),
].sort();

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  expect(Object.keys(texts).sort()).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) {
    expect(text.trim(), key).not.toBe("");
    // what is filled in stays
    const english = LABELS[key.replace("view.", "") as keyof typeof LABELS];
    if (english && key.startsWith("view."))
      expect((text.match(/\{\w+\}/g) ?? []).sort(), key).toEqual(
        (english.match(/\{\w+\}/g) ?? []).sort(),
      );
  }
});
