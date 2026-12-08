// Every app fragment ships English, French, German and Russian texts: each bundle holds exactly
// the English keys (the ones the workbench and system.settings derive from the manifest, plus
// those the client code reads), so no text stays English after a switch and no key is stale.
import { describe, expect, it } from "vitest";
import { formatSize } from "../fragments/files/client/model.js";
import { formatBytes, formatZoom } from "../fragments/image-viewer/client/zoom.js";
import { APP_FRAGMENTS, englishKeys, fragmentTexts, LOCALES } from "./l10n-keys.js";

const folder = (name: string) => new URL(`../fragments/${name}`, import.meta.url).pathname;

describe("l10n bundles", () => {
  for (const name of APP_FRAGMENTS) {
    const texts = fragmentTexts(folder(name));
    const english = englishKeys(texts);

    it(`${name}: the English keys hold every derived text`, () => {
      expect(english.length).toBeGreaterThan(0);
      for (const key of texts.derived.keys()) expect(english).toContain(key);
    });

    for (const locale of LOCALES.filter((l) => l !== "en")) {
      it(`${name}: the ${locale} bundle has exactly the English keys`, () => {
        const bundle = texts.bundles.get(locale);
        expect(bundle, `no ${locale} bundle`).toBeDefined();
        expect(Object.keys(bundle ?? {}).sort()).toEqual(english);
      });

      it(`${name}: the ${locale} bundle keeps each text's placeholders`, () => {
        const bundle = texts.bundles.get(locale) ?? {};
        const en = texts.bundles.get("en") ?? {};
        const placeholders = (text: string) =>
          [...text.matchAll(/\{[\w.-]+\}/g)].map((m) => m[0]).sort();
        for (const key of english) {
          const source = en[key] ?? texts.derived.get(key) ?? "";
          expect(placeholders(bundle[key] ?? ""), `${locale} ${key}`).toEqual(placeholders(source));
        }
      });
    }
  }
});

describe("formats in the interface language", () => {
  it("sizes", () => {
    expect(formatSize(1536, "fr", ["o", "Ko", "Mo", "Go", "To"])).toBe("1,5 Ko");
    expect(formatSize(1536, "de")).toBe("1,5 KB");
    expect(formatSize(12, "ru", ["Б", "КБ"])).toBe("12 Б");
  });

  it("zoom and bytes", () => {
    expect(formatZoom(1.5, "en")).toBe("150%");
    expect(formatZoom(1.5, "fr")).toMatch(/^150\s%$/);
    expect(formatBytes(1536, "de")).toBe("1,5 KB");
  });
});
