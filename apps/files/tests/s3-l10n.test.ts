// The S3 fragment's texts: English, French, German and Russian bundles holding exactly the
// English keys (those derived from its manifest and those its code reads), placeholders kept, as
// tests/l10n-bundles.test.ts checks the other fragments of the app.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { englishKeys, fragmentTexts, LOCALES } from "./l10n-keys.js";

const folder = new URL("../fragments/s3", import.meta.url).pathname;
const texts = fragmentTexts(folder);
const english = englishKeys(texts);

/** The keys the client code reads through `t("<key>", …)` (and the per-field required texts). */
function codeKeys(): string[] {
  const keys = new Set<string>();
  for (const file of readdirSync(`${folder}/client`)) {
    if (!/\.tsx?$/.test(file)) continue;
    const source = readFileSync(`${folder}/client/${file}`, "utf8");
    for (const m of source.matchAll(/\bt\(\s*"([a-z][\w.-]*)"/g)) keys.add(m[1] as string);
  }
  for (const field of ["title", "endpoint", "region", "bucket", "accessKeyId", "secretAccessKey"])
    keys.add(`error.required.${field}`);
  return [...keys].sort();
}

describe("the S3 fragment's l10n bundles", () => {
  it("the English bundle holds every key the code reads", () => {
    const en = texts.bundles.get("en") ?? {};
    for (const key of codeKeys()) expect(Object.keys(en), key).toContain(key);
  });

  for (const locale of LOCALES.filter((l) => l !== "en")) {
    it(`the ${locale} bundle has exactly the English keys, placeholders kept`, () => {
      const bundle = texts.bundles.get(locale) ?? {};
      expect(Object.keys(bundle).sort()).toEqual(english);
      const en = texts.bundles.get("en") ?? {};
      const placeholders = (text: string) =>
        [...text.matchAll(/\{[\w.-]+\}/g)].map((m) => m[0]).sort();
      for (const key of english)
        expect(placeholders(bundle[key] ?? ""), `${locale} ${key}`).toEqual(
          placeholders(en[key] ?? texts.derived.get(key) ?? ""),
        );
    });
  }
});
