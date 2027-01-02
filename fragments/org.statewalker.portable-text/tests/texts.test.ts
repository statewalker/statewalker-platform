// The editor speaks the interface language (#1170): every text its page half asks for is one the
// view sends it, and each has its German, French and Russian.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Ctx } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import { setTexts, t } from "../client/i18n.js";
import { pageTexts, TEXTS, TOOLS } from "../src/texts.js";

const CLIENT = join(import.meta.dirname, "..", "client");
const L10N = join(import.meta.dirname, "..", "src", "l10n");
const of = (locale: string) =>
  JSON.parse(readFileSync(join(L10N, `${locale}.json`), "utf8")) as Record<string, string>;

test("every text the page half asks for is sent to it, with the same English", () => {
  const asked = (readdirSync(CLIENT, { recursive: true }) as string[])
    .filter((f) => /\.tsx?$/.test(f))
    .flatMap((f) => [
      ...readFileSync(join(CLIENT, f), "utf8").matchAll(
        /\bt\(\s*"([^"]+)",\s*\{[^}]*\},\s*"([^"]+)",?\s*\)/g,
      ),
    ]);
  expect(asked.length).toBeGreaterThan(40);
  const tools = new Set<string>(TOOLS.map((id) => `tools.${id}`));
  for (const [, key = "", english] of asked)
    if (!tools.has(key)) expect(TEXTS[key], key).toBe(english);
});

test.each(["de", "fr", "ru"])("%s has each of them", (locale) => {
  const texts = of(locale);
  expect(Object.keys(TEXTS).filter((key) => !texts[key]?.trim())).toEqual([]);
});

test("the page half draws the texts it was given, and the English of the others", async () => {
  const de = of("de");
  const ctx = {
    t: async (key: string, english: string) => de[key] ?? english,
    get: () => ({
      translator: async () => (key: string, english: string) =>
        key === "page.tools.quote" ? "Zitat" : english,
    }),
  } as unknown as Ctx;
  const given = await pageTexts(ctx);
  expect(setTexts(given)).toBe(true);
  expect(setTexts(given)).toBe(false);
  expect(t("links.new", {}, "New note")).toBe("Neue Notiz");
  expect(t("properties.remove", { key: "tags" }, "Remove {key}")).toBe("tags entfernen");
  expect(t("tools.quote", {}, "Quote")).toBe("Zitat");
  expect(t("tools.table", {}, "Table")).toBe("Table");
  expect(setTexts(undefined)).toBe(true);
});
