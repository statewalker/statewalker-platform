// Every icon a menu, a view or a button names is one of the kit's: a name it does not have is drawn
// as an empty sheet of paper, which says nothing (#1107).

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const KIT = join(ROOT, "packages/core.ui.view-shadcn/src/internal/components/icon.tsx");
/** What names an icon: `icon: "x"`, and the kit's own element. */
const NAMED = /\bicon: "([a-z0-9-]+)"|<Icon\b[^>]*?\bname="([a-z0-9-]+)"/g;

test("the icons that are named exist", () => {
  const kit = readFileSync(KIT, "utf8");
  const table = /const ICONS\b[^=]*= \{([\s\S]*?)\n\};/.exec(kit)?.[1] ?? "";
  const known = new Set([...table.matchAll(/^ {2}"?([a-z0-9-]+)"?:/gm)].map((m) => m[1]));
  expect(known.size).toBeGreaterThan(100);
  const wrong: string[] = [];
  let named = 0;
  // (in the kit itself `icon` is a button's size too)
  for (const folder of ["packages", "fragments"])
    for (const module of readdirSync(join(ROOT, folder)).filter((m) => !m.startsWith("core.ui")))
      for (const half of ["src", "client"]) {
        let files: string[] = [];
        try {
          files = readdirSync(join(ROOT, folder, module, half), { recursive: true }) as string[];
        } catch {} // no such half
        for (const file of files.filter((f) => /\.tsx?$/.test(f) && !/generated|examples/.test(f)))
          for (const m of readFileSync(join(ROOT, folder, module, half, file), "utf8").matchAll(
            NAMED,
          )) {
            named++;
            const name = m[1] ?? m[2];
            if (!known.has(name)) wrong.push(`${folder}/${module}/${half}/${file}: ${name}`);
          }
      }
  expect(named).toBeGreaterThan(200);
  expect(wrong).toEqual([]);
});
