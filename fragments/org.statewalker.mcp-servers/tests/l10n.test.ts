// The sidecar org.statewalker.mcp-servers.l10n is complete: every text the fragment asks
// (`ctx.t("<key>", …)`), its declared errors and the keys its contributions derive (its menu item
// and its view's tab), in de, fr and ru.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import * as api from "../src/api.js";

const SRC = join(import.meta.dirname, "..", "src");
const SIDECAR = join(SRC, "l10n");
const asked = readdirSync(SRC)
  .filter((f) => f.endsWith(".ts"))
  .flatMap((f) => [...readFileSync(join(SRC, f), "utf8").matchAll(/\bt\(\s*"([^"]+)"/g)])
  .map((m) => m[1] as string);
const errors = Object.values(api).flatMap((t) =>
  typeof t === "object" && (t as { kind?: string }).kind === "command"
    ? Object.keys((t as { errors?: object }).errors ?? {}).map((code) => `error.${code}`)
    : [],
);
const KEYS = [
  ...new Set([
    ...asked,
    ...errors,
    ...Object.keys(api.TOOL_ERRORS).map((code) => `error.${code}`),
    "menus.settings.org.statewalker.mcp-servers/show",
    "views.servers",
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
