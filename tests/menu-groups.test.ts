// Every menu item of the repository's fragments names a group its menu has (`menuGroup`): a
// mistyped one would sit alone at the menu's end. An application's fragments are not all there, so
// the groups any fragment declares count.

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  declaredContributions,
  type MenuGroup,
  type MenuItem,
} from "../packages/core.sdk/src/index.js";

const FRAGMENTS = join(import.meta.dirname, "..", "fragments");
/** What only the settings and the bars draw: a row with no groups. */
const FLAT = [
  "settings",
  "commands",
  ...["activitybar", "statusbar", "start"].map((bar) => `system.workbench/${bar}`),
];

test("every menu item names a declared group", { timeout: 60_000 }, async () => {
  const groups = new Set<string>();
  const items: (MenuItem & { fragment: string })[] = [];
  for (const fragment of readdirSync(FRAGMENTS)) {
    const entry = join(FRAGMENTS, fragment, "src", "index.ts");
    if (!existsSync(entry)) continue;
    const module = (await import(/* @vite-ignore */ entry)) as { default: object };
    for (const c of declaredContributions(module.default) ?? []) {
      if (c.kind === "menuGroup") groups.add(`${(c as MenuGroup).menu}: ${(c as MenuGroup).id}`);
      const own = c.kind === "menu" ? [c] : c.kind === "command" ? (c.menus ?? []) : [];
      items.push(...own.map((item) => ({ ...item, fragment })));
    }
  }
  expect(items.length).toBeGreaterThan(60);
  const wrong = items
    .filter((i) => !FLAT.includes(i.menu))
    // an item of the explorer's toolbar with no group is a button, not an entry of its menu
    .filter((i) => i.group || i.menu !== "system.explorer/title")
    .filter((i) => !groups.has(`${i.menu}: ${i.group}`))
    .map((i) => `${i.fragment}: "${i.title}" in ${i.menu}, group ${i.group}`);
  expect(wrong).toEqual([]);
});
