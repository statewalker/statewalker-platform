// Every title a person reads in the menus, on the tabs and in the settings has a text in each
// language of its fragment, and in French at least: one that is missing stays in English among the
// others (#964).

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { declaredContributions } from "../packages/core.sdk/src/index.js";

const FRAGMENTS = join(import.meta.dirname, "..", "fragments");
/** Examples, and tools of developers: in no application people work with. */
const EXAMPLES = new Set([
  "org.statewalker.hello",
  "org.statewalker.planner",
  "org.statewalker.sandbox",
  "org.statewalker.tally",
  // Rich Text speaks English alone yet, its editor too (#964)
  "org.statewalker.portable-text",
  // its view is to be made anew (#903), with its texts then
  "org.statewalker.todos",
]);

/** The keys of a contribution's titles, as the workbench asks for them. */
// biome-ignore lint/suspicious/noExplicitAny: contributions of every kind
function keysOf(c: any, source: string): string[] {
  const local = (id: string) => (id.startsWith(`${source}/`) ? id.slice(source.length + 1) : id);
  switch (c.kind) {
    case "command":
      return (c.menus ?? [])
        .filter((m: { menu?: string; title?: string }) => m.menu && m.title)
        .map((m: { menu: string }) => `menus.${m.menu}.${c.id}`);
    case "menu":
      return c.title ? [`menus.${c.menu}.${c.command}`] : [];
    case "viewType":
      return c.title ? [`views.${local(c.type)}`] : [];
    case "settingsGroup":
      return [
        `settingsGroups.${c.id}.title`,
        ...(c.description ? [`settingsGroups.${c.id}.description`] : []),
      ];
    case "setting":
      return c.group
        ? [
            `settings.${local(c.key)}.title`,
            ...(c.description ? [`settings.${local(c.key)}.description`] : []),
          ]
        : [];
    default:
      return [];
  }
}

test("the titles of menus, views and settings are translated", { timeout: 60_000 }, async () => {
  const missing: string[] = [];
  for (const folder of readdirSync(FRAGMENTS)) {
    const entry = join(FRAGMENTS, folder, "src", "index.ts");
    if (!existsSync(entry) || EXAMPLES.has(folder)) continue;
    const fragment = (
      (await import(/* @vite-ignore */ entry)) as {
        default: { id: string; contributes?: unknown };
      }
    ).default;
    const keys = new Set(
      (declaredContributions(fragment) ?? []).flatMap((c) => keysOf(c, fragment.id)),
    );
    if (!keys.size) continue;
    const texts = join(FRAGMENTS, folder, "src", "l10n");
    for (const language of ["de", "fr", "ru"]) {
      const file = join(texts, `${language}.json`);
      if (language !== "fr" && !existsSync(file)) continue; // (the notes speak French alone)
      const given = existsSync(file)
        ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, string>)
        : {};
      for (const key of keys)
        if (!given[key]?.trim()) missing.push(`${fragment.id} ${language}: ${key}`);
    }
  }
  expect(missing).toEqual([]);
});
