// The fragment guide and the site's home page show code cut from real files, each introduced by its path (docs/guide/
// WRITING.md). Every line a snippet shows must still be in the file it names, so a page fails here
// when the code it quotes moves on. `// …` marks a cut and is not compared.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const root = join(import.meta.dirname, "..");

interface Snippet {
  line: number;
  file: string;
  code: string[];
}

/** The fences of `page` whose introduction, the sentence that ends with ":" right before them, names
 * a file of the repository: the last path it names. */
function snippets(page: string): Snippet[] {
  const lines = readFileSync(join(root, page), "utf8").split("\n");
  const found: Snippet[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*```(ts|tsx|json)\s*$/.test(lines[i] as string)) continue;
    const end = lines.findIndex((l, j) => j > i && /^\s*```\s*$/.test(l));
    let from = i - 1;
    while (from >= 0 && lines[from]?.trim() === "") from--;
    let start = from;
    while (start > 0 && lines[start - 1]?.trim() && !lines[start - 1]?.trim().startsWith("```"))
      start--;
    const intro = lines.slice(start, from + 1).join(" ");
    const paths = [
      ...intro.matchAll(/`((?:packages|fragments|apps|site|scripts)\/[\w./-]+\.(?:tsx?|json))`/g),
    ].map((m) => m[1] as string);
    const file = paths.at(-1);
    if (file && intro.trimEnd().endsWith(":"))
      found.push({ line: i + 1, file, code: lines.slice(i + 1, end) });
    i = end;
  }
  return found;
}

const pages = [
  ...readdirSync(join(root, "docs/guide"))
    .filter((f) => /^\d\d-.*\.md$/.test(f))
    .map((f) => `docs/guide/${f}`),
  "site/content/index.md",
];

test.each(pages)("%s quotes the code as it is", (page) => {
  const stale: string[] = [];
  for (const { line, file, code } of snippets(page)) {
    if (!existsSync(join(root, file))) {
      stale.push(`${page}:${line} ${file} does not exist`);
      continue;
    }
    const source = new Set(
      readFileSync(join(root, file), "utf8")
        .split("\n")
        .map((l) => l.trim()),
    );
    code.forEach((text, n) => {
      const shown = text.trim();
      if (shown && !shown.startsWith("// …") && !source.has(shown))
        stale.push(`${page}:${line + n + 1} ${file}: ${shown}`);
    });
  }
  expect(stale).toEqual([]);
});

test("the snippets are found", () => {
  expect(snippets("site/content/index.md")).toHaveLength(1);
  expect(pages.flatMap(snippets).length).toBeGreaterThan(30);
});
