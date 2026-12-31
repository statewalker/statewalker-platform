// The sidecar org.statewalker.file-sync.l10n is complete (statewalker-platform#371): every text of
// the Sync view, its tab, its menu and its commands' errors, in French, German and Russian. Read
// from its files: the sidecar depends on this fragment, not the other way round.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import { TEXTS } from "../src/texts.js";

const SIDECAR = join(import.meta.dirname, "..", "src", "l10n");
/** Every declared error's code, across the commands (one text each, `error.<code>`). */
const CODES = new Set(
  Object.values(api).flatMap((v) =>
    typeof v === "object" && (v as { kind?: unknown })?.kind === "command"
      ? Object.keys((v as { errors?: object }).errors ?? {})
      : [],
  ),
);
const KEYS = [
  ...Object.keys(TEXTS),
  ...[...CODES].map((code) => `error.${code}`),
  "views.sync",
  "menus.view.org.statewalker.file-sync/show",
].sort();

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  expect(
    Object.keys(texts)
      .filter((k) => !k.startsWith("help."))
      .sort(),
  ).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) expect(text.trim(), key).not.toBe("");
});

test.each(["fr", "de", "ru"])("%s keeps each error's parameters", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  const params = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const token of Object.values(api)) {
    const errors = (token as { kind?: unknown; errors?: Record<string, { description: string }> })
      .errors;
    for (const [code, schema] of Object.entries(errors ?? {}))
      expect(params(texts[`error.${code}`] ?? ""), code).toEqual(params(schema.description));
  }
});
