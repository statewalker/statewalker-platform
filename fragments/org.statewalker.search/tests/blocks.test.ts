// What an index holds of a file, as pure functions: its sections and their pieces as the chain cut
// them, without their headings and fences; a section's text; a heading's title.

import type { DocumentPiece } from "@statewalker/fragment.build/api";
import { expect, test } from "vitest";
import { headingOf, indexed, sectionText, textsOf, untabled } from "../src/blocks.js";

const piece = (section: string, part: number, title: string, text: string): DocumentPiece => ({
  section,
  part,
  title,
  text,
  place: { startLine: 1, endLine: 9 },
});

test("each piece is found by its section's title and its own text, said once", () => {
  const { sections, blocks } = indexed([
    piece("", 0, "a.md", "Intro."),
    piece("setup", 0, "Setup", "# Setup #\n\nInstall it."),
    piece("setup", 1, "Setup", "# more"),
    piece("use-it", 0, "Use it!", "Use it!\n=======\nRun it."),
    piece("only", 0, "Only", "## Only"),
    piece("page-2", 0, "Page 2", "The second page."),
    piece("odd", 0, "Odd", "# Another\ntext"),
  ]);
  expect(sections.map((s) => s.key)).toEqual(["", "setup", "use-it", "only", "page-2", "odd"]);
  expect(sections[1]).toEqual({ key: "setup", title: "Setup", startLine: 1, endLine: 9 });
  expect(blocks).toEqual([
    ["0.0", "a.md\nIntro."],
    ["1.0", "Setup\nInstall it."],
    ["1.1", "Setup\n# more"],
    ["2.0", "Use it!\nRun it."],
    ["3.0", "Only\n"],
    ["4.0", "Page 2\nThe second page."],
    ["5.0", "Odd\n# Another\ntext"],
  ]);
});

test("a chunk of code or data is without the fence around it, however it is cut", () => {
  const texts = textsOf([
    piece("p1", 0, "a.ts", "```ts\nconst a = 1;\n```"),
    piece("p2", 0, "a.ts", "````md\n```\nx"),
    piece("p2", 1, "a.ts", "```\n````"),
    piece("p3", 0, "a.ts", "no fence ```"),
  ]).map((p) => p.text);
  expect(texts).toEqual(["const a = 1;", "```\nx", "```", "no fence ```"]);
});

test("a section's text: its own, and when it is long the part that was found", () => {
  const section = (markdown: string, key = "a") => ({ key, title: "A", markdown });
  expect(sectionText(section("# A\n\ntext\n"))).toBe("text");
  expect(sectionText(section("```js\nlet a;\n```", "p1"))).toBe("let a;");
  const long = `# A\n\n${"word ".repeat(3000)}end of it`;
  expect(sectionText(section(long))).toHaveLength(8000);
  expect(sectionText(section(long), "end of it")).toBe("end of it");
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

test("a long heading is read in no time, whatever it holds", () => {
  const gap = " ".repeat(200_000);
  const start = performance.now();
  expect(headingOf(`# a${gap}b`)).toBe(`a${gap}b`);
  expect(headingOf(`# a${gap}b\u2028x`)).toBeUndefined();
  expect(headingOf(`# a${" #".repeat(100_000)}b`)).toMatch(/^a # .*b$/);
  for (const text of [`# a${gap}b\nText.`, `${gap}\n===`, "`".repeat(200_000), `---${gap}x`])
    expect(indexed([piece("a", 0, "a", text), piece("p1", 0, "a", text)]).blocks).toHaveLength(2);
  expect(performance.now() - start).toBeLessThan(1000);
});

test("a snippet of a table shows its cells, without the table's marks", () => {
  const table = "Costs | Item | Euros | | --- | :---: | | Deposit | 6000 | | Tiles | 1250 |";
  expect(untabled(table, true)).toBe("Costs · Item · Euros · Deposit · 6000 · Tiles · 1250");
  expect(untabled(table, false)).toBe("Costs · Item · Euros · Deposit · 6000 · Tiles · 1250");
  // a cut that left the table's second line out
  expect(untabled("| Tiles | 1250 |", true)).toBe("Tiles · 1250");
  expect(untabled("if (a || b) c | d", false)).toBe("if (a || b) c | d");
});
