// Every translated fragment's sidecar holds every text it asks for: each literal `t("key", …)` in
// the fragment's folder is in its fr, de and ru messages (its `<id>.l10n` sidecar's `<locale>.json`, in its package's `./l10n` entry, `src/l10n/`), and the three agree on their keys
// (apps/files' l10n-bundles and s3-l10n tests, statewalker-root#827). Every fragment of the
// repository's fragments/ with a sidecar, whichever applications run it (moved from
// apps/platform-model, statewalker-platform#338).

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

const FRAGMENTS = join(import.meta.dirname, "..", "fragments");
/** The folder holding a fragment's sources. */
const fragmentFolder = (id: string) => join(FRAGMENTS, id, "src");
/** The folder of a fragment's default sidecar (`<id>.l10n`): its package's `./l10n` entry
 * (statewalker/statewalker-root#951). */
const sidecarFolder = (host: string) => join(fragmentFolder(host), "l10n");
const ids = readdirSync(FRAGMENTS).filter((d) => existsSync(fragmentFolder(d)));
const LOCALES = ["fr", "de", "ru"];
const hosts = ids.filter((d) =>
  LOCALES.every((l) => existsSync(join(sidecarFolder(d), `${l}.json`))),
);

function keysAsked(dir: string): Set<string> {
  const keys = new Set<string>();
  for (const name of readdirSync(dir, { recursive: true }) as string[]) {
    if (!/\.tsx?$/.test(name) || name.includes(".test.")) continue;
    for (const m of readFileSync(join(dir, name), "utf8").matchAll(/\bt\(\s*"([^"]+)"/g))
      keys.add(m[1] as string);
  }
  return keys;
}

// A plural text is one key: each locale gives the categories its language has (`items.one`,
// `items.few`, …, `items.other`).
const PLURAL = /\.(zero|one|two|few|many|other)$/;
const has = (have: Record<string, string>, key: string) => key in have || `${key}.other` in have;
const base = (keys: string[]) => [...new Set(keys.map((k) => k.replace(PLURAL, "")))].sort();

const messages = (host: string, locale: string): Record<string, string> =>
  JSON.parse(readFileSync(join(sidecarFolder(host), `${locale}.json`), "utf8"));

test("the translated fragments are found", () => {
  expect(hosts).toEqual(
    expect.arrayContaining([
      "system.files",
      "system.explorer",
      "system.s3",
      "system.workbench",
      "org.statewalker.chat",
      "org.statewalker.wiki",
      "org.statewalker.fsm-process",
    ]),
  );
});

describe.each(hosts)("%s", (host) => {
  test.each(LOCALES)("%s has every text the fragment asks for", (locale) => {
    const have = messages(host, locale);
    const missing = [...keysAsked(fragmentFolder(host))].filter((k) => !has(have, k));
    expect(missing).toEqual([]);
  });
  test("fr, de and ru hold the same keys", () => {
    const [fr, ...others] = LOCALES.map((l) => base(Object.keys(messages(host, l))));
    for (const keys of others) expect(keys).toEqual(fr);
  });
});

// What the page's own code asks for (statewalker-platform#1170): a client half's texts are its
// fragment's, sent with its view, or the workbench's (`page.<key>`), as the shell's are.
const SHELL = join(import.meta.dirname, "..", "packages", "core.shell.browser", "src");
/** Examples and tools of developers, in no application people work with, and applications with no
 * text of their own. */
const ENGLISH_ONLY = new Set([
  "org.statewalker.hello",
  "org.statewalker.planner",
  "org.statewalker.sandbox",
  "org.statewalker.tally",
]);

/** The keys of the texts in the page code under `dir`: `t("key", "English")`, `t("key", values,
 * "English")`, and a tool's `["tools.key", "English"]`. */
function keysDrawn(dir: string): Set<string> {
  const keys = new Set<string>();
  for (const name of existsSync(dir) ? (readdirSync(dir, { recursive: true }) as string[]) : []) {
    if (!/\.tsx?$/.test(name) || name.includes(".test.") || name.includes("node_modules")) continue;
    const text = readFileSync(join(dir, name), "utf8");
    for (const m of text.matchAll(/\bt\(\s*"([\w.-]+)",\s*(?:\{[^}]*\},\s*)?["`]/g))
      keys.add(m[1] as string);
    for (const m of text.matchAll(/\[\s*"(tools\.[\w-]+)",\s*"/g)) keys.add(m[1] as string);
  }
  return keys;
}

test("every text with a key that the page draws is translated", () => {
  const missing: string[] = [];
  const look = (host: string, dir: string) => {
    for (const locale of LOCALES) {
      const own = hosts.includes(host) ? messages(host, locale) : {};
      const page = messages("system.workbench", locale);
      for (const key of keysDrawn(dir))
        if (!has(own, key) && !has(own, `view.${key}`) && !has(page, `page.${key}`))
          missing.push(`${host} ${locale}: ${key}`);
    }
  };
  for (const id of ids) if (!ENGLISH_ONLY.has(id)) look(id, join(FRAGMENTS, id, "client"));
  // the page's own texts have no fragment: their keys are looked up as `page.<key>` only
  look("the page", SHELL);
  expect(missing).toEqual([]);
});

test("a fragment that asks for texts has a sidecar with them", () => {
  const bare = ids.filter(
    (id) => !hosts.includes(id) && !ENGLISH_ONLY.has(id) && keysAsked(fragmentFolder(id)).size,
  );
  expect(bare).toEqual([]);
});

// The right-to-left fixture (statewalker/statewalker-root#911, ADR rtl-and-white-labelling): the
// workbench's Arabic, complete, so the page can be switched to a right-to-left language and back.
test("system.workbench's Arabic, the right-to-left fixture, has every text it asks for", () => {
  const ar = messages("system.workbench", "ar");
  const missing = [...keysAsked(fragmentFolder("system.workbench"))].filter((k) => !has(ar, k));
  expect(missing).toEqual([]);
  expect(base(Object.keys(ar))).toEqual(base(Object.keys(messages("system.workbench", "fr"))));
  const sidecar = readFileSync(join(sidecarFolder("system.workbench"), "index.ts"), "utf8");
  expect(sidecar).toMatch(/locales: \{[^}]*\bar\b/);
});

// No platform name on screen (statewalker/statewalker-root#917): the page's texts, in every
// language the chrome ships, name no platform ("in this tab", not "CellB in this tab").
test("the page's texts name no platform, in any language", () => {
  const dir = sidecarFolder("system.workbench");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const texts = JSON.parse(readFileSync(join(dir, file), "utf8")) as Record<string, string>;
    const named = Object.entries(texts).filter(
      ([key, text]) => key.startsWith("page.") && /cellb|statewalker/i.test(text),
    );
    expect(named, file).toEqual([]);
  }
});
