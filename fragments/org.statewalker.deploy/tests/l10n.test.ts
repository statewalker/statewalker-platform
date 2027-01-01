// The sidecar org.statewalker.deploy.l10n is complete: every text the fragment asks
// (`ctx.t("<key>", …)`) and the keys its contributions derive (its menu item), in de, fr and ru.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const SRC = join(import.meta.dirname, "..", "src");
const SIDECAR = join(SRC, "l10n");
const asked = readdirSync(SRC)
  .filter((f) => f.endsWith(".ts"))
  .flatMap((f) => [...readFileSync(join(SRC, f), "utf8").matchAll(/\bt\(\s*"([^"]+)"/g)])
  .map((m) => m[1] as string);
const ID = "org.statewalker.deploy";
const DERIVED = [
  `menus.view.${ID}/show`,
  `menus.run.${ID}/deploy`,
  "views.deployments",
  `storages.deployment.title`,
  ...["not-found", "not-built", "nothing", "uncommitted", "hidden", "too-large", "taken"],
  ...["no-deployment", "no-release", "no-preview", "bad-folder", "not-empty"],
  ...["no-addresses", "address-taken", "has-address"],
].map((key) => (/[./]/.test(key) ? key : `error.${key}`));
const KEYS = [...new Set([...asked, ...DERIVED])].sort();

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  // the help pages are checked with every fragment's (the repository's tests/help.test.ts)
  expect(
    Object.keys(texts)
      .filter((key) => !key.startsWith("help."))
      .sort(),
  ).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) expect(text.trim(), key).not.toBe("");
});
