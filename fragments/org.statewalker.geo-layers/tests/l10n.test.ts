// The sidecar org.statewalker.geo-layers.l10n is complete: every error its commands declare, in de, fr
// and ru, with what is filled in.

import { expect, test } from "vitest";
import * as api from "../src/api.js";
import de from "../src/l10n/de.json" with { type: "json" };
import fr from "../src/l10n/fr.json" with { type: "json" };
import ru from "../src/l10n/ru.json" with { type: "json" };

const ENGLISH: Record<string, string> = {
  "action.turn": "Make a PMTiles File",
  turning: "{name} as PMTiles",
  ...Object.fromEntries(
    Object.values(api).flatMap((token) =>
      typeof token === "object" && "errors" in token
        ? Object.entries(token.errors ?? {}).map(([code, { description }]) => [
            `error.${code}`,
            description ?? "",
          ])
        : [],
    ),
  ),
};
const filled = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

test.each(Object.entries({ de, fr, ru }))("%s has every key, and only those", (_, texts) => {
  expect(Object.keys(texts).sort()).toEqual(Object.keys(ENGLISH).sort());
  for (const [key, text] of Object.entries(texts))
    expect(filled(text), key).toEqual(filled(ENGLISH[key] as string));
});
