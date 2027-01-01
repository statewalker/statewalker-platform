// A dialog's buttons say what they do ("Rename", "Delete"), in every fragment: a person who reads
// only the buttons knows what a click does. An "OK" says nothing, and a dialog that names no
// buttons gets one.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const ROOT = join(import.meta.dirname, "..", "fragments");
const SAYS_NOTHING = /["'`](?:OK|Ok|Yes|No|Continue|Submit|Confirm)["'`]/;

/** The object literal that starts at `at` in `text`. */
function literal(text: string, at: number): string {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    if (text[i] === "{") depth++;
    if (text[i] === "}" && --depth === 0) return text.slice(at, i + 1);
  }
  return text.slice(at);
}

test("the fragments' dialogs name what their buttons do", () => {
  const wrong: string[] = [];
  let dialogs = 0;
  for (const fragment of readdirSync(ROOT))
    for (const half of ["src", "client"]) {
      let files: string[] = [];
      try {
        files = readdirSync(join(ROOT, fragment, half), { recursive: true }) as string[];
      } catch {} // no such half
      for (const file of files.filter((f) => /\.tsx?$/.test(f) && !/generated|examples/.test(f))) {
        const text = readFileSync(join(ROOT, fragment, half, file), "utf8");
        const line = (at: number) =>
          `${fragment}/${half}/${file}:${text.slice(0, at).split("\n").length}`;
        // the workbench's dialogs (not `ctx.ask`, a client's own question, which has its buttons)
        for (const m of text.matchAll(/(?<!ctx|scope)\.ask\(\{|\bask\(ctx, \{/g)) {
          const spec = literal(text, m.index + m[0].length - 1);
          if (!/\btitle\b/.test(spec)) continue;
          dialogs++;
          if (!/\bchoices\b/.test(spec)) wrong.push(`${line(m.index)}: no buttons named`);
          else if (SAYS_NOTHING.test(spec.slice(spec.search(/\bchoices\b/))))
            wrong.push(`${line(m.index)}: a button that says nothing`);
        }
        for (const m of text.matchAll(/\bsubmitLabel: "(?:OK|Yes)"/g)) wrong.push(line(m.index));
      }
    }
  expect(dialogs).toBeGreaterThan(20);
  expect(wrong).toEqual([]);
});
