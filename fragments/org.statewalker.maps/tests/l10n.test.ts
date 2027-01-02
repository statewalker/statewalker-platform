// The sidecar org.statewalker.maps.l10n is complete: every text the fragment asks
// (`ctx.t("<key>", …)`) and the keys its contributions derive, in de, fr and ru.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DescribeLayer } from "@statewalker/fragment.geo-layers/api";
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
// why a layer of org.statewalker.geo-layers is not drawn
const layers = Object.keys(DescribeLayer.errors ?? {}).map((code) => `error.layer.${code}`);
const KEYS = [
  ...new Set([
    ...asked,
    ...errors,
    ...layers,
    ...Object.keys(LABELS).map((key) => `map.${key}`),
    "providers.org.statewalker.maps/editor",
    `menus.file.${api.NewMap.id}`,
    ...["title", "text", "keywords"].map((key) => `help.maps.${key}`),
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
    const english = LABELS[key.replace("map.", "") as keyof typeof LABELS];
    if (english && key.startsWith("map."))
      expect((text.match(/\{\w+\}/g) ?? []).sort(), key).toEqual(
        (english.match(/\{\w+\}/g) ?? []).sort(),
      );
  }
});
