// The sidecar org.statewalker.charts.l10n is complete: every text the fragment asks
// (`ctx.t("<key>", …)`) and the keys its contributions derive (its view, its errors, its help), in de, fr and ru.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { DrawChart, MakeChart } from "../src/api.js";

const SRC = join(import.meta.dirname, "..", "src");
const SIDECAR = join(SRC, "l10n");
const asked = readdirSync(SRC)
  .filter((f) => f.endsWith(".ts"))
  .flatMap((f) => [...readFileSync(join(SRC, f), "utf8").matchAll(/\bt\(\s*"([^"]+)"/g)])
  .map((m) => m[1] as string);
const KEYS = [
  ...new Set([
    ...asked,
    ...[DrawChart, MakeChart].flatMap(({ errors }) =>
      Object.keys(errors ?? {}).map((code) => `error.${code}`),
    ),
    `menus.file.${MakeChart.id}`,
    "views.chart-result",
    "help.charts.title",
    "help.charts.text",
    "help.charts.keywords",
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
