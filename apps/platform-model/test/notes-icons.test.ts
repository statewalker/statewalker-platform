// @vitest-environment jsdom
// Every icon the notes fragments name (their menu items, their tabs) is one the page draws: the
// page's Icon (ui.view.shadcn) has a fixed map, and a name not in it falls back to a plain file
// (statewalker-root#831).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import notes from "@statewalker/fragment.notes";
import notesExport from "@statewalker/fragment.notes-export";
import { expect, test } from "vitest";

const kit = join(import.meta.dirname, "../../../packages-react/ui.view.shadcn");
const source = readFileSync(join(kit, "src/internal/components/icon.tsx"), "utf8");
const map = source.slice(
  source.indexOf("const ICONS"),
  source.indexOf("};", source.indexOf("const ICONS")),
);
const known = new Set([...map.matchAll(/^\s*"?([a-z][a-z0-9-]*)"?:/gm)].map((m) => m[1]));

// biome-ignore lint/suspicious/noExplicitAny: contributions are plain data
const iconsOf = async (fragment: any) => {
  // biome-ignore lint/suspicious/noExplicitAny: a link the contributions only close over
  const contributions = fragment.contributes({} as any) as { kind: string; icon?: string }[];
  const icons = contributions.filter((c) => c.kind === "menu" && c.icon).map((c) => c.icon);
  return { icons };
};

test("the icon map is read", () => {
  expect(known.has("folder")).toBe(true);
  expect(known.has("notebook-pen")).toBe(true);
});

test.each([
  ["org.statewalker.notes", notes],
  ["org.statewalker.notes-export", notesExport],
])("%s names only icons the page draws", async (_id, fragment) => {
  const { icons } = await iconsOf(fragment);
  // biome-ignore lint/suspicious/noExplicitAny: a recording renderer
  const surfaces: any[] = [];
  // the client half the fragment declares (src/client.ts, or client/*.tsx for a React one)
  const file = join(
    import.meta.dirname,
    "../../../fragments",
    fragment.id,
    "src",
    String(fragment.client?.source),
  );
  const client = await import(pathToFileURL(file).href);
  client.activate({ define: () => {}, surface: (s: unknown) => surfaces.push(s) });
  const all = [...icons, ...surfaces.map((s) => s.icon)];
  expect(all.length).toBeGreaterThan(0);
  expect(all.filter((i) => !known.has(String(i)))).toEqual([]);
});
