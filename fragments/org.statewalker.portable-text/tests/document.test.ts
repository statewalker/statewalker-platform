// Saving through the rich-text editor writes again only what was edited (client/document.ts).
import type { PortableTextBlock } from "@portabletext/editor";
import { describe, expect, it, test } from "vitest";
import { type MarkdownDocument, readDocument, writeDocument } from "../client/document.js";

type Block = PortableTextBlock & { children?: { text: string }[]; markdown?: string };

const NOTE = `---
tags: [plan]
owner: "Ada"   # who asks
---

Restoration
===========

A line that is
wrapped by hand, with *stars* and __bars__.
* one
* two

  with a second paragraph

See [the plan][p] and https://example.com today.[^1]

[p]: plan.md "The plan"

$$
a_1 + b_2
$$

3. third
4. fourth

[^1]: Said by _Ada_,
    on two lines.

\`\`\`js echo
const a   =  1;
\`\`\`

<details>
<summary>More</summary>
</details>

> [!NOTE]
> Bring the *key*.

| A | B |
|---|:-:|
| 1 | \`x\` |
`;

/** The blocks after an edit of the text of the one that holds `text`. */
function edit(doc: MarkdownDocument, text: string, to: string): PortableTextBlock[] {
  const blocks = structuredClone(doc.blocks) as Block[];
  for (const block of blocks) {
    if (block.markdown?.includes(text)) block.markdown = block.markdown.replace(text, to);
    const child = block.children?.find((c) => c.text.includes(text));
    if (child) child.text = child.text.replace(text, to);
  }
  return blocks;
}

describe("an unchanged document", () => {
  const texts: Record<string, string> = {
    "a note with everything": NOTE,
    "an empty file": "",
    "blank lines alone": "\n\n",
    "properties alone": "---\na: 1\n---\n",
    "empty properties": "---\n---\ntext\n",
    "no newline at the end": "# A\ntext",
    "blank lines at both ends": "\n\ntext\n\n\n",
    "Windows line ends": NOTE.replace(/\n/g, "\r\n"),
    "mixed line ends": "a\r\n\r\nb\n\nc\r\n",
    "a tab in a list": "-\tone\n\n\ttwo\n",
    "a rule at the top": "---\n\ntext\n",
  };
  for (const [name, text] of Object.entries(texts))
    it(`is the file, letter for letter: ${name}`, () => {
      const doc = readDocument(text);
      expect(writeDocument(doc, doc.blocks)).toBe(text);
      // the editor gives its own copy, its fields in another order, and empty lists
      const copy = doc.blocks.map((block) => ({
        markDefs: [],
        ...Object.fromEntries(Object.entries(structuredClone(block)).reverse()),
      })) as unknown as PortableTextBlock[];
      expect(writeDocument(doc, copy)).toBe(text);
    });
});

test("an edited paragraph is the only part written again", () => {
  const text = NOTE.replace("__bars__.\n*", "__bars__.\n\n*");
  const doc = readDocument(text);
  const paragraph = "A line that is\nwrapped by hand, with *stars* and __bars__.";
  const saved = writeDocument(doc, edit(doc, "A line that is", "A line which is"));
  expect(saved).toBe(
    text.replace(paragraph, "A line which is wrapped by hand, with _stars_ and **bars**."),
  );
});

test("properties are one block of text, written first", () => {
  const doc = readDocument(NOTE);
  expect(doc.blocks[0]).toMatchObject({
    _type: "source",
    properties: true,
    markdown: '---\ntags: [plan]\nowner: "Ada"   # who asks\n---',
  });
  expect(writeDocument(doc, edit(doc, "[plan]", "[plan, roof]"))).toBe(
    NOTE.replace("[plan]", "[plan, roof]"),
  );
  const [properties, title, ...rest] = doc.blocks as [
    PortableTextBlock,
    PortableTextBlock,
    ...PortableTextBlock[],
  ];
  expect(writeDocument(doc, [title, properties, ...rest])).toBe(NOTE);
});

test("what the blocks can't hold is kept as Markdown", () => {
  const kept = readDocument(NOTE)
    .blocks.filter((b) => b._type === "source")
    .map((b) => (b as Block).markdown?.split("\n")[0]);
  expect(kept).toEqual(expect.arrayContaining(["3. third"]));
  expect(kept.some((line) => line?.startsWith("[^1]:"))).toBe(true);
});

test("link definitions stay when the text around them is edited or deleted", () => {
  const text = "One.\n\n[p]: plan.md\n\nSee [the plan][p].\n";
  const doc = readDocument(text);
  expect(writeDocument(doc, edit(doc, "One", "Two"))).toBe(text.replace("One", "Two"));
  expect(writeDocument(doc, doc.blocks.slice(1))).toContain("[p]: plan.md");
  expect(writeDocument(doc, [])).toBe("[p]: plan.md\n");
});

test("a new block, a deleted one, and one moved leave the others as they were", () => {
  const text = "*a*\n\n* b\n\nc\nd\n";
  const doc = readDocument(text);
  const [a, b, c] = doc.blocks as [PortableTextBlock, PortableTextBlock, PortableTextBlock];
  const added = { ...structuredClone(c), _key: "new", children: [{ _type: "span", text: "x" }] };
  expect(writeDocument(doc, [a, added as never, b, c])).toBe("*a*\n\nx\n\n* b\n\nc\nd\n");
  expect(writeDocument(doc, [a, c])).toBe("*a*\n\nc\nd\n");
  expect(writeDocument(doc, [c, a, b])).toBe("c\nd\n\n*a*\n\n* b\n");
});

test("pieces that touch in the file still do after an edit elsewhere", () => {
  const text = "# A\ntext *one*\n\nlast\n";
  const doc = readDocument(text);
  expect(writeDocument(doc, edit(doc, "last", "end"))).toBe("# A\ntext *one*\n\nend\n");
});

test("an edit in a file with Windows line ends keeps them", () => {
  const doc = readDocument("# A\r\n\r\n*b*\r\n\r\nc\r\n");
  expect(writeDocument(doc, edit(doc, "c", "d"))).toBe("# A\r\n\r\n*b*\r\n\r\nd\r\n");
});

test("an edit undone gives the file again", () => {
  const doc = readDocument(NOTE);
  const there = edit(doc, "Restoration", "Repair");
  expect(writeDocument(doc, there)).not.toBe(NOTE);
  expect(writeDocument(doc, edit({ ...doc, blocks: there }, "Repair", "Restoration"))).toBe(NOTE);
});

test("a document emptied is an empty file, and an empty one takes text", () => {
  expect(writeDocument(readDocument("text\n"), [])).toBe("");
  const typed = readDocument("hello\n").blocks;
  expect(writeDocument(readDocument(""), typed)).toBe("hello\n");
});

describe("a list is written as a whole", () => {
  const item = (text: string, level: number, listItem: string) =>
    ({
      _type: "block",
      _key: text,
      style: "normal",
      listItem,
      level,
      markDefs: [],
      children: [{ _type: "span", _key: "s", text, marks: [] }],
    }) as unknown as PortableTextBlock;

  test.each([
    ["1. a\n   - b\n\nend\n", 2, item("NEW", 2, "bullet"), "1. a\n   - b\n   - NEW\n\nend\n"],
    ["1. a\n2. b\n\nend\n", 2, item("NEW", 1, "number"), "1. a\n2. b\n3. NEW\n\nend\n"],
    ["1. a\n2. b\n", 0, item("NEW", 1, "number"), "1. NEW\n2. a\n3. b\n"],
    ["1. a\n", 1, item("NEW", 2, "bullet"), "1. a\n   - NEW\n"],
  ])("an item added at the end or the start of %j", (text, at, added, saved) => {
    const doc = readDocument(text);
    expect(writeDocument(doc, doc.blocks.toSpliced(at, 0, added))).toBe(saved);
  });

  test.each([
    ["1. a\n- b\n\nend\n", "1. a\n   - b\n\nend\n"],
    ["1. a\n- b\n- c\n\nend\n", "1. a\n   - b\n- c\n\nend\n"],
  ])("an item of the list below, nested under this one: %j", (text, saved) => {
    const doc = readDocument(text);
    const nested = doc.blocks.map((b, i) => (i === 1 ? { ...b, level: 2 } : b));
    expect(writeDocument(doc, nested)).toBe(saved);
  });

  test("the list beside an edited one stays as it was", () => {
    const text = "* a\n* b\n\n1. c\n";
    const doc = readDocument(text);
    expect(writeDocument(doc, edit(doc, "c", "d"))).toBe("* a\n* b\n\n1. d\n");
  });
});

test("a footnote that is one word or an address is kept as text, and its reference too", () => {
  const text = "Said word[^1].\n\n[^1]: https://example.com\n";
  const doc = readDocument(text);
  expect((doc.blocks[1] as Block).markdown).toBe("[^1]: https://example.com");
  expect(writeDocument(doc, edit(doc, "word", "WORD"))).toBe(text.replace("word", "WORD"));
});

test("math is kept as text, its backslashes too", () => {
  for (const text of [
    "$$\n\\begin{matrix}\na \\\\\nb\n\\end{matrix}\n$$ word\n",
    "See $\\{x\\}$ word\n",
  ]) {
    const doc = readDocument(text);
    expect(writeDocument(doc, edit(doc, "word", "WORD"))).toBe(text.replace("word", "WORD"));
  }
  // a price is not math, nor is what code says
  expect(readDocument("$5 or `$$`\n").blocks[0]?._type).toBe("block");
});

test("an edit in a file with both line ends keeps each of the others", () => {
  const text = "a\r\n\r\nword\n\nc\r\n";
  const doc = readDocument(text);
  expect(writeDocument(doc, edit(doc, "word", "WORD"))).toMatch(/^a\r\n\r\nWORD(\r?\n){2}c\r\n$/);
  const one = readDocument("a\n\nb\n\nc\r\n\nd\n");
  expect(writeDocument(one, edit(one, "b", "B"))).toBe("a\n\nB\n\nc\r\n\nd\n");
});

test("an edited table is one Markdown can hold: a header, a line of text in each cell", () => {
  const doc = readDocument("| A | B |\n| --- | ---: |\n| a | b |\n");
  const [table] = doc.blocks as unknown as [
    { headerRows: number; rows: { cells: { value: object[] }[] }[] },
  ];
  const line = (text: string, more = {}) => ({
    _type: "block",
    _key: text,
    style: "normal",
    markDefs: [],
    children: [{ _type: "span", _key: `${text}-`, text, marks: [] }],
    ...more,
  });
  const edited = structuredClone(table);
  edited.headerRows = 0;
  const cell = edited.rows[1]?.cells[0] as { value: object[] };
  cell.value = [
    line("one"),
    line("two", { listItem: "bullet", level: 1 }),
    line("x", { style: "h2" }),
  ];
  expect(writeDocument(doc, [edited] as never)).toBe(
    "| A | B |\n| --- | ---: |\n| one<br />two<br />x | b |\n",
  );
});

test("a table with cells beyond its header's is kept as text: no edit drops them", () => {
  for (const table of [
    "|cmd|what|\n|-|-|\n|`a|b`|either|\n|c|d|",
    "a|b\n-|-\n1|2|3",
    "| a | b |\n|-|-|\n| 1 | 2 | |",
    "> | a | b |\n> |-|-|\n> | 1 | 2 | 3 |",
  ]) {
    const doc = readDocument(`word\n\n${table}\n`);
    expect(doc.blocks[1]?._type, table).toBe("source");
    expect(writeDocument(doc, edit(doc, "word", "WORD"))).toBe(`WORD\n\n${table}\n`);
  }
  for (const table of ["a|b\n-|-\n1\\|2|3", "| a | b |\n|-|-|\n| 1 |\n| `x\\|y` | 2 |"])
    expect(readDocument(table).blocks[0]?._type, table).toBe("table");
});

test("each column keeps its alignment when columns are added, moved and deleted", () => {
  const doc = readDocument("| A | B | C |\n| :--- | ---: | :---: |\n| a | b | c |\n");
  const [table] = doc.blocks as unknown as [{ rows: { cells: { _key: string }[] }[] }];
  const columns = (change: (cells: { _key: string }[]) => unknown[]) => {
    const edited = structuredClone(table);
    for (const row of edited.rows) row.cells = change(row.cells) as { _key: string }[];
    return writeDocument(doc, [edited] as never).split("\n")[1];
  };
  expect(columns(([, b, c]) => [b, c])).toBe("| ---: | :---: |");
  expect(columns(([a, b, c]) => [b, c, a])).toBe("| ---: | :---: | :--- |");
  const added = { _type: "cell", _key: "new", value: [] };
  expect(columns((cells) => [added, ...cells])).toBe("| --- | :--- | ---: | :---: |");
});

test("a code block's language never ends its fence", () => {
  const doc = readDocument("a\n\n```js\none()\n```\n\n# H\n");
  const blocks = doc.blocks.map((b) => (b._type === "code" ? { ...b, language: "```j`s\n" } : b));
  expect(writeDocument(doc, blocks)).toBe("a\n\n```js\none()\n```\n\n# H\n");
});

test("a table's empty header and its empty rows are rows as the others", () => {
  const text = "|  |  |\n| --- | --- |\n|  |  |\n";
  const doc = readDocument(text);
  const table = doc.blocks[0] as unknown as {
    rows: { cells: { value: { children: { text: string }[] }[] }[] }[];
  };
  expect(table.rows).toHaveLength(2);
  const edited = structuredClone(table);
  const span = edited.rows[0]?.cells[0]?.value[0]?.children[0];
  if (span) span.text = "Lamp";
  expect(writeDocument(doc, [edited as never])).toBe("| Lamp |  |\n| --- | --- |\n|  |  |\n");
});

// a space that somebody else just typed stands at a line's end until their next word
// (statewalker-platform#1034)
test("the spaces at the ends of the lines nobody edited stay", () => {
  const list = readDocument("- [ ] because larch \n- [ ] windows\n\nend\n");
  expect(writeDocument(list, edit(list, "windows", "Bbb windows"))).toBe(
    "- [ ] because larch \n- [ ] Bbb windows\n\nend\n",
  );
  expect(writeDocument(list, edit(list, "because", "only because"))).toBe(
    "- [ ] only because larch \n- [ ] windows\n\nend\n",
  );
  const last = readDocument("* one\n\n* two ");
  expect(writeDocument(last, edit(last, "one", "once"))).toMatch(/two $/m);
  const above = readDocument("because larch \n\nwindows\n");
  expect(writeDocument(above, edit(above, "windows", "Bbb windows"))).toBe(
    "because larch \n\nBbb windows\n",
  );
});

test("they stay in a numbered list whose numbers change", () => {
  const list = readDocument("1. ladder\n2. because larch \n3. nails\n\nend\n");
  const [first, ...rest] = structuredClone(list.blocks);
  const roof = structuredClone(first) as Block;
  Object.assign(roof, { _key: "roof", children: [{ ...roof.children?.[0], text: "roof" }] });
  const added = writeDocument(list, [roof as never, first as never, ...rest]);
  expect(added).toBe("1. roof\n2. ladder\n3. because larch \n4. nails\n\nend\n");
  expect(writeDocument(list, rest)).toBe("1. because larch \n2. nails\n\nend\n");
});

test("a line's own edit takes no space back", () => {
  const doc = readDocument("- one \n- two\n");
  expect(writeDocument(doc, edit(doc, "one", "one."))).toBe("- one.\n- two\n");
});
