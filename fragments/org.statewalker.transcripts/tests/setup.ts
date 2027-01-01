// The tests' setup: the sources of its two Workers (src/generated/*.js), which the fragment's build
// generates, generated when they are not there yet; and the smallest speech model, as an application
// ships it (scripts/ship-speech.ts), downloaded once and kept in node_modules/. SPEECH_MODELS=<folder>
// takes it from there: no network is needed then.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
/** An application's folder that only ships files. */
export const APPLICATION = join(root, "node_modules/.cache/speech-tests");

export default function setup() {
  const node = (...args: string[]) => execFileSync(process.execPath, args, { stdio: "inherit" });
  if (!["sound", "speech"].every((n) => existsSync(join(root, `src/generated/${n}.js`))))
    node(join(root, "scripts/build-workers.mjs"));
  if (!existsSync(join(APPLICATION, "shipped/org.statewalker.transcripts/manifest.json")))
    node("--experimental-strip-types", join(root, "scripts/ship-speech.ts"), APPLICATION, "tiny");
}
