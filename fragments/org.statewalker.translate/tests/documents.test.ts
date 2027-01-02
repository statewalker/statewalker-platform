// Documents taken apart and put together again: what is no words keeps its letters.

import { expect, test } from "vitest";
import { takenApart } from "../src/documents.js";
import { partsOf, wrongIn } from "../src/marks.js";
import { inLines } from "../src/subtitles.js";

/** A translation that can be followed: the words in capitals, the marks as they are. */
const loud = (text: string) =>
  text.replace(/<\/?\d+\/?>|&lt;|[^<&]+|[<&]/g, (its) =>
    /^(?:<\/?\d|&lt;)/.test(its) ? its : its.toUpperCase(),
  );
const translated = (name: string, source: string) => {
  const taken = takenApart(name, source);
  return taken.write(taken.pieces.map((p) => loud(p.text)));
};
const pieces = (name: string, source: string) => takenApart(name, source).pieces.map((p) => p.text);

const PAGE = `---
title: The offer
description: "For: a friend"
slug: the-offer
draft: false
---

# The offer {#offer}

See [the *list* of prices](prices.md "All of them") and \`npm run x\`, or <https://a.example/b>.
It goes on here,  
and breaks there. A snake_case word, 5 * 3, \\*no star\\*.

> [!NOTE]
> Said by **Ann** in a quote,
> over two lines.

- [ ] to do: $a_b + c$ and ![a picture](a.png)
  - below https://a.example/c_d.
    1. third

\`\`\`js
const title = "stays";
\`\`\`

| Name | Price |
| :--- | ----: |
| A \\| b | **5** euros |
| [[Page\\|label]] | 12 |

Setext heading
--------------

$$
x = words
$$

<details>
<summary>More</summary>

Inside<br/>of it[^1]. See [here][ref] and [Ref].

</details>

<!-- a comment
of two lines -->

    indented code

[^1]: A footnote.
[ref]: https://a.example "Title"
`;

test("Markdown: nothing changes when nothing is translated, or each piece by itself", () => {
  const taken = takenApart("a.md", PAGE);
  expect(taken.write([])).toBe(PAGE);
  expect(takenApart("a.md", PAGE.replaceAll("\n", "\r\n")).write([])).toBe(
    PAGE.replaceAll("\n", "\r\n"),
  );
});

test("Markdown: the words change, and no markup, address, code or formula", () => {
  expect(translated("a.md", PAGE)).toBe(`---
title: THE OFFER
description: "FOR: A FRIEND"
slug: the-offer
draft: false
---

# THE OFFER {#offer}

SEE [THE *LIST* OF PRICES](prices.md "All of them") AND \`npm run x\`, OR <https://a.example/b>. IT GOES ON HERE,  
AND BREAKS THERE. A SNAKE_CASE WORD, 5 \\* 3, \\*NO STAR\\*.

> [!NOTE]
> SAID BY **ANN** IN A QUOTE, OVER TWO LINES.

- [ ] TO DO: $a_b + c$ AND ![A PICTURE](a.png)
  - BELOW https://a.example/c_d.
    1. THIRD

\`\`\`js
const title = "stays";
\`\`\`

| NAME | PRICE |
| :--- | ----: |
| A \\| B | **5** EUROS |
| [[Page\\|LABEL]] | 12 |

SETEXT HEADING
--------------

$$
x = words
$$

<details>
<summary>MORE</summary>

INSIDE<br/>OF IT[^1]. SEE [HERE][ref] AND [REF][Ref].

</details>

<!-- a comment
of two lines -->

    indented code

[^1]: A FOOTNOTE.
[ref]: https://a.example "Title"
`);
});

test("Markdown: a piece knows its heading, and which marks only change the look", () => {
  const { pieces } = takenApart("a.md", "# Roof\n\nA **bold** [link](x).\n");
  expect(pieces).toMatchObject([
    { text: "Roof" },
    { text: "A <1>bold</1> <2>link</2>.", soft: [1], under: "Roof" },
  ]);
});

test("what comes back is written as words, never as markup", () => {
  const made = (text: string) => takenApart("a.md", "Words.\n").write([text]);
  expect(made("# Title")).toBe("\\# Title\n");
  expect(made("1. One\n\n2. Two")).toBe("1\\. One 2. Two\n");
  expect(made("[x](javascript:1) <img src=x> `a` **b**")).toBe(
    "\\[x](javascript:1) \\<img src=x> \\`a\\` \\*\\*b\\*\\*\n",
  );
  expect(takenApart("a.md", "|a|\n|-|\n|b|\n").write(["x | y", "z"])).toBe("|x \\| y|\n|-|\n|z|\n");
  expect(takenApart("a.md", "---\ntitle: a b\n---\n").write(["x: y\nz: 1"])).toBe(
    '---\ntitle: "x: y z: 1"\n---\n',
  );
  expect(
    takenApart("a.vtt", "WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n").write(["a\n\n<b> --> c"]),
  ).toBe("WEBVTT\n\n00:01.000 --> 00:02.000\na &lt;b&gt; → c\n");
  expect(takenApart("a.txt", "One\ntwo\n\nThree\n").write(["a\n\nb", "c"])).toBe("a\nb\n\nc\n");
});

test("words of a document that look like a mark are words", () => {
  expect(pieces("a.md", "Is a <1> here?\n")).toEqual(["Is a &lt;1> here?"]);
  expect(translated("a.txt", "is <1> here\n")).toBe("IS <1> HERE\n");
});

const SRT = `1
00:00:01,000 --> 00:00:03,500
{\\an8}<i>A roof over
our heads</i>

2
00:00:04,000 --> 00:00:05,000
- Who is it?
- Me.

3
00:00:06,000 --> 00:00:07,000
♪
`;
test("subtitles: the numbers, times and places stay; long phrases get a second line", () => {
  expect(takenApart("a.srt", SRT).write([])).toBe(SRT);
  expect(pieces("a.srt", SRT)).toEqual([
    "<1/><2>A roof over our heads</2>",
    "- Who is it?",
    "- Me.",
  ]);
  expect(translated("a.srt", SRT)).toBe(
    SRT.replace("A roof over\nour heads", "A ROOF OVER OUR HEADS")
      .replace("- Who is it?", "- WHO IS IT?")
      .replace("- Me.", "- ME."),
  );
  const long = "Ein Dach über unseren Köpfen, das im Frühjahr neu gedeckt werden muss";
  expect(takenApart("a.srt", SRT).write([`<1/><2>${long}</2>`])).toContain(
    "{\\an8}<i>Ein Dach über unseren Köpfen, das im\nFrühjahr neu gedeckt werden muss</i>\n",
  );
  expect(inLines("<v Ann Lee>one two", 2)).toEqual(["<v Ann Lee>one", "two"]);
  const vtt =
    "WEBVTT - words\n\nNOTE words\n\na\n00:01.000 --> 00:02.000 line:0\n<v Ann>Tom &amp; I</v>\n";
  expect(translated("a.vtt", vtt)).toBe(vtt.replace("Tom &amp; I", "TOM &amp; I"));
});

test("an answer is taken only with the marks, placeholders and addresses of its piece", () => {
  const piece = { text: "See <1>the <2>offer</2></1>, {name}<3/>.", soft: [2] };
  expect(wrongIn(piece, "Siehe <1>das <2>Angebot</2></1>, {name}<3/>.")).toBeUndefined();
  expect(wrongIn(piece, "{name}<3/>: <1><2>Angebot</2></1>")).toBeUndefined();
  for (const [answer, why] of [
    ["", "no words"],
    ["<1>das <2>Angebot</1></2>, {name}<3/>", "crossed"],
    ["<1>das <2>Angebot</2></1>, {name}", "mark 3 is missing"],
    ["<1>das <2>Angebot</2></1>, {name}<3/><3/>", "twice"],
    ["<1>das <2>Angebot</2></1>, {name}<3/><4/>", "has not"],
    ["<1>das <2>Angebot</2></1>, {Name}<3/>", "placeholder"],
    ["<1>das <2>Angebot</2></1>, {name}<3/> www.evil.example", "address"],
    ["<1>das Angebot</1>, {name}<3/>", "mark 2 is missing"],
    [`<1>das <2>Angebot</2></1>, {name}<3/> ${"und ".repeat(200)}`, "longer"],
  ])
    expect(wrongIn(piece, answer as string), answer).toContain(why);
  // only the look is lost
  expect(wrongIn(piece, "<1>das Angebot</1>, {name}<3/>", true)).toBeUndefined();
  expect(wrongIn(piece, "das <2>Angebot</2>, {name}<3/>", true)).toContain("mark 1");
  expect(partsOf("a<1>b</1><2/>")).toEqual(["a", { open: 1 }, "b", { close: 1 }, { alone: 2 }]);
});

test("Markdown: a bracket written as a sign is a word, and a formula stays", () => {
  for (const line of [
    "\\[TODO] check the roof\n",
    "- \\[ACME] says so\n\nNext.\n",
    "\\[TODO\\] check\n\nNext.\n",
    "\\[one\n\nNext \\]\n",
    "# One ## {#a}\n\n## Two ##  \n\n### C#\n",
  ])
    expect(takenApart("a.md", line).write([])).toBe(line);
  expect(pieces("a.md", "\\[TODO] check the roof\n")).toEqual(["[TODO] check the roof"]);
  expect(pieces("a.md", "- \\[ACME] says so\n\nNext.\n")).toEqual(["[ACME] says so", "Next."]);
  expect(pieces("a.md", "\\[TODO\\] check\n\nNext.\n")).toEqual(["[TODO] check", "Next."]);
  expect(pieces("a.md", "\\[one\n\nNext \\]\n")).toEqual(["[one", "Next ]"]);
  for (const formula of [
    "\\[\nx = words\n\n+ y\n\\]\n",
    "\\[ x = words \\]\n",
    "\\[ x\n= y \\].\n",
  ])
    expect(pieces("a.md", `${formula}\nNext.\n`)).toEqual(["Next."]);
  expect(pieces("a.md", "# One ## {#a}\n\n## Two ##  \n\n### C#\n")).toEqual(["One", "Two", "C#"]);
});

test("Markdown: words round a formula are translated, and the formula stays", () => {
  for (const [source, made] of [
    ["\\[ E = mc^2 \\] where E is energy.\n", "\\[ E = mc^2 \\] WHERE E IS ENERGY.\n"],
    ["\\[ \\{x\\} \\] (one)\n", "\\[ \\{x\\} \\] (ONE)\n"],
    ["We have \\(a_b\\) and \\[x\\], so\n", "WE HAVE \\(a_b\\) AND \\[x\\], SO\n"],
    [
      "\\[ \\begin{aligned}\na &= b \\\\\n+ c &= d\n\\end{aligned} \\] where b\n- one\n",
      "\\[ \\begin{aligned} a &= b \\\\\n+ c &= d \\end{aligned} \\] WHERE B\n- ONE\n",
    ],
    ["\\[ x\n>= 3 \\] where\n", "\\[ x >= 3 \\] WHERE\n"],
    ["So \\[see [it](https://a.example/?b=3)\\].\n", "SO \\[SEE [IT](https://a.example/?b=3)].\n"],
    ["> \\[\n> a \\\\\n> b\n> \\] and\n", "> \\[ a \\\\\n> b \\] AND\n"],
  ] as const) {
    expect(takenApart("a.md", source).write([])).toBe(source);
    expect(translated("a.md", source)).toBe(made);
  }
});

test("a text made to be slow is read in time", () => {
  const at = Date.now();
  for (const its of ["[", "*a ", "<b>", "`a", "_a", "$a", "> ", "|", "![", "**a*", "\\"])
    takenApart("a.md", its.repeat(60_000 / its.length)).write([]);
  const spaces = " ".repeat(80_000);
  for (const its of [
    `# a${spaces}b`,
    `# a${" #".repeat(40_000)}b`,
    `a${spaces}b`,
    `---\ntitle: a${spaces}b\n---\n`,
    `|a\n|-${" -".repeat(40_000)}b|`,
    `a\n|${"-|".repeat(40_000)}b`,
    "a\n".repeat(40_000),
    "a  \n".repeat(30_000),
    "\\[ a\n".repeat(20_000),
    `${"<b x>".repeat(20_000)}</B`,
    "\\[ a\n- b \\] c\n".repeat(8_000),
    "\\(a ".repeat(30_000),
  ]) {
    const taken = takenApart("a.md", its);
    taken.write(taken.pieces.map(({ text }) => text));
  }
  const taken = takenApart("a.txt", `a${spaces}b`);
  taken.write([`a${spaces}b${"\n".repeat(40_000)}c`]);
  for (const its of ["<i>", "{\\", "a-->\nb\n"]) takenApart("a.srt", its.repeat(20_000));
  const said = (text: string) => `1\n00:00:01,000 --> 00:00:02,000\n${text}\n`;
  // tags of other names each
  const tags = Array.from(
    { length: 15_000 },
    (_, i) => `<${[...String(i + 10_000)].map((n) => "abcdefghij"[Number(n)]).join("")}>`,
  );
  takenApart("a.srt", said(tags.join("")));
  takenApart("a.md", tags.join(""));
  for (const its of ["<", "{", "a ", "<i>a ", "a<"]) {
    const cue = takenApart("a.srt", said("One"));
    cue.write([its.repeat(80_000 / its.length)]);
    takenApart("a.srt", said(its.repeat(80_000 / its.length)));
    inLines(its.repeat(80_000 / its.length), 2);
  }
  expect(Date.now() - at).toBeLessThan(5000);
});
