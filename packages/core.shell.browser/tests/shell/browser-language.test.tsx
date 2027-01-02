// The pages for signing in speak the browser's language: no workspace sends them its texts yet.

import { expect, test } from "vitest";
import { spokenHere } from "../../src/shell/browser-language.js";

test("the first language of the browser that the page speaks, English where there is none", async () => {
  const title = async (...languages: string[]) => {
    const { locale, texts } = await spokenHere(languages);
    return [locale, texts["page.signIn.title"]];
  };
  expect(await title("de-CH", "en")).toEqual(["de", "Anmelden"]);
  expect(await title("nl", "fr-FR", "de")).toEqual(["fr", "Se connecter"]);
  expect(await title("en-GB", "de")).toEqual(["en", undefined]);
  expect(await title("nl", "en", "de")).toEqual(["en", undefined]);
  expect(await title("nl")).toEqual(["en", undefined]);
  expect(await title()).toEqual(["en", undefined]);
});
