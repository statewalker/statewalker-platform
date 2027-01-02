// Tailwind 4 reads `max-h-[--its]` as no value at all (it is `max-h-(--its)`): a list of a hundred
// choices then ran out of the window, and its first ones could not be reached.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

test("no class names a CSS variable as Tailwind 3 did", () => {
  const root = join(import.meta.dirname, "..");
  const wrong = execFileSync("git", ["ls-files", "*.tsx"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter(Boolean)
    .flatMap((file) =>
      [...readFileSync(join(root, file), "utf8").matchAll(/[\w-]+-\[--[\w-]+\]/g)].map(
        ([its]) => `${file}: ${its}`,
      ),
    );
  expect(wrong).toEqual([]);
});
