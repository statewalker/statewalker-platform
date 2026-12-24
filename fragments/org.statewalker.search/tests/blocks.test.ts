// A document's blocks as pure functions (statewalker/statewalker-root#862; the wiki's sections,
// moved here with its index): Markdown at its headings, text in chunks, which files are indexed,
// and a stable hash.

import { describe, expect, test } from "vitest";
import { blocksOf, hashOf, headingOf, indexable } from "../src/blocks.js";

describe("blocksOf", () => {
  test("splits Markdown at its headings, with 1-based line ranges and unique keys", () => {
    const md = [
      "Intro text.", // 1
      "", // 2
      "# Setup", // 3
      "Install it.", // 4
      "```sh", // 5
      "# not a heading", // 6
      "```", // 7
      "## Setup", // 8
      "Again.", // 9
      "# Use it!", // 10
      "Run it.", // 11
    ].join("\n");
    const sections = blocksOf("guide/intro.md", md);
    expect(sections.map((s) => [s.key, s.title, s.startLine, s.endLine])).toEqual([
      ["", "intro.md", 1, 2],
      ["setup", "Setup", 3, 7],
      ["setup-2", "Setup", 8, 9],
      ["use-it", "Use it!", 10, 11],
    ]);
    expect(sections[1]?.text).toContain("# not a heading");
    // a section's text is its body: its title is apart
    expect(sections[1]?.text.startsWith("Install it.")).toBe(true);
    expect(sections[3]?.text).toBe("Run it.");
  });

  test("drops an empty preamble; a heading with no text is still a section", () => {
    const sections = blocksOf("a.md", "\n# Only\n");
    expect(sections.map((s) => s.key)).toEqual(["only"]);
  });

  test("splits plain text into paragraph chunks", () => {
    const long = Array.from({ length: 30 }, (_, i) => `Paragraph ${i} ${"word ".repeat(20)}`);
    const sections = blocksOf("notes.txt", long.join("\n\n"));
    expect(sections.length).toBeGreaterThan(1);
    expect(sections[0]).toMatchObject({ key: "p1", title: "notes.txt", startLine: 1 });
    expect(sections.every((s) => s.text.length <= 1600)).toBe(true);
    expect(sections.at(-1)?.endLine).toBe(59);
  });
});

test("headingOf: the title of a heading, without its closing hashes", () => {
  const titles = {
    "# Title": "Title",
    "###### Deep ##  ": "Deep",
    "#\tC# ": "C",
    "# a # b # #": "a # b #",
    "# ###": "#",
    "####### Seven": undefined,
    "#Title": undefined,
    "# ": undefined,
    " # Indented": undefined,
  };
  for (const [line, title] of Object.entries(titles))
    expect([line, headingOf(line)]).toEqual([line, title]);
});

test("a long heading is split in no time, whatever it holds", () => {
  const gap = " ".repeat(200_000);
  const start = performance.now();
  expect(headingOf(`# a${gap}b`)).toBe(`a${gap}b`);
  expect(headingOf(`# a${gap}b\u2028x`)).toBeUndefined();
  expect(headingOf(`# a${" #".repeat(100_000)}b`)).toMatch(/^a # .*b$/);
  expect(blocksOf("a.md", `# a${gap}b\nText.`)).toHaveLength(1);
  expect(performance.now() - start).toBeLessThan(1000);
});

test("indexable: text files, prose, data and code, never in dot folders or node_modules", () => {
  expect(indexable("a/b.md")).toBe(true);
  expect(indexable("b.MARKDOWN")).toBe(true);
  expect(indexable("c.txt")).toBe(true);
  expect(indexable("src/main.ts")).toBe(true);
  expect(indexable("d.pdf")).toBe(false);
  expect(indexable("e.png")).toBe(false);
  expect(indexable(".project/x.md")).toBe(false);
  expect(indexable("node_modules/x/readme.md")).toBe(false);
  expect(indexable(".env")).toBe(false);
});

test("hashOf is stable and tells texts apart", () => {
  expect(hashOf("abc")).toBe(hashOf("abc"));
  expect(hashOf("abc")).not.toBe(hashOf("abd"));
});
