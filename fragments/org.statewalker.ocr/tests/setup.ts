// The tests' setup: the sources of its two Workers (src/generated/*.js), which the fragment's
// build generates, generated when they are not there yet; and Tesseract with English and
// German, as an application ships them (scripts/ship-ocr.ts), downloaded once and kept in
// node_modules/. OCR_MODELS=<folder> takes the languages from there: no network is needed then.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
/** An application's folder that only ships files. */
export const APPLICATION = join(root, "node_modules/.cache/ocr-tests");

export default function setup() {
  const node = (...args: string[]) => execFileSync(process.execPath, args, { stdio: "inherit" });
  if (!["extractor", "reader"].every((n) => existsSync(join(root, `src/generated/${n}.js`))))
    node(join(root, "scripts/build-reader.mjs"));
  if (!existsSync(join(APPLICATION, "shipped/org.statewalker.ocr/manifest.json")))
    node(
      "--experimental-strip-types",
      join(root, "scripts/ship-ocr.ts"),
      APPLICATION,
      "eng",
      "deu",
    );
}
