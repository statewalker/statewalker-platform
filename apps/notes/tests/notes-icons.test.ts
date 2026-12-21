// @vitest-environment jsdom
// Every icon the notes fragments name (their menu items, their tabs) is one the page draws: the
// page's Icon (core.ui.view-shadcn) has a fixed map, and a name not in it falls back to a plain file
// (statewalker-root#831).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import notes from "@statewalker/fragment.notes";
import notesExport from "@statewalker/fragment.notes-export";
import { expect, test } from "vitest";

const kit = join(import.meta.dirname, "../../../packages/core.ui.view-shadcn");
const source = readFileSync(join(kit, "src/internal/components/icon.tsx"), "utf8");
const map = source.slice(
  source.indexOf("const ICONS"),
  source.indexOf("};", source.indexOf("const ICONS")),
);
const known = new Set([...map.matchAll(/^\s*"?([a-z][a-z0-9-]*)"?:/gm)].map((m) => m[1]));

// biome-ignore lint/suspicious/noExplicitAny: contributions are plain data
const iconsOf = (fragment: any): unknown[] => {
  // biome-ignore lint/suspicious/noExplicitAny: a link the contributions only close over
  const contributions = (fragment.contributes ?? []) as unknown as {
    kind: string;
    icon?: string;
    menus?: { icon?: string }[];
  }[];
  // its menu items (a command's own, or apart) and its view types' tabs
  return contributions.flatMap((c) =>
    [
      ...(c.kind === "menu" || c.kind === "viewType" ? [c.icon] : []),
      ...(c.menus ?? []).map((m) => m.icon),
    ].filter(Boolean),
  );
};

test("the icon map is read", () => {
  expect(known.has("folder")).toBe(true);
  expect(known.has("notebook-pen")).toBe(true);
});

test.each([
  ["org.statewalker.notes", notes],
  ["org.statewalker.notes-export", notesExport],
])("%s names only icons the page draws", (_id, fragment) => {
  const all = iconsOf(fragment);
  expect(all.length).toBeGreaterThan(0);
  expect(all.filter((i) => !known.has(String(i)))).toEqual([]);
});
