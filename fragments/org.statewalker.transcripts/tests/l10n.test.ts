// The sidecar org.statewalker.transcripts.l10n is complete: every text the fragment asks
// (`ctx.t("<key>", …)`) and the keys its contributions derive (its errors, its help), in de, fr and ru.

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
const KEYS = [
  ...new Set([
    ...asked,
    ...Object.values(api).flatMap((its) =>
      typeof its === "object" && "errors" in its
        ? Object.keys(its.errors ?? {}).map((code) => `error.${code}`)
        : [],
    ),
    // asked by what org.statewalker.pdf-tools lends
    "cancel",
    "open",
    // `trouble.${its}`
    "trouble.damaged",
    "trouble.no-sound",
    "trouble.unknown-sound",
    ...Object.keys(LABELS),
    ...["key", "limit", "locked", "refused", "unreachable"].map((why) => `refused.${why}`),
    "views.service-key",
    "settingsGroups.org.statewalker.transcripts/speech.title",
    "settingsGroups.org.statewalker.transcripts/speech.description",
    ...["", "openai", "cloudflare"].map((its) => `settings.service.choices.${its}`),
    ...["service", "service-address", "service-account", "service-model", "service-search"].flatMap(
      (its) => [`settings.${its}.title`, `settings.${its}.description`],
    ),
    "settings.listen.title",
    "settings.listen.description",
    "help.transcripts.title",
    "help.transcripts.text",
    "help.transcripts.keywords",
  ]),
].sort();

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  expect(Object.keys(texts).sort()).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) expect(text.trim(), key).not.toBe("");
});
