// A file's content as a document: the readers of the library (`./content`) and the command
// `read-document` with the adapters fragments provide.

import { type CommandFailure, defineFragment, provide } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import { MAX_ANSWER, MarkdownAdapter, ReadDocument, WriteFile } from "../src/api.js";
import {
  blocksToMarkdown,
  decodeText,
  documentOf,
  markdownDocument,
  sectionKeys,
  textDocument,
  Unreadable,
} from "../src/content/index.js";
import { testRuntime } from "./app.js";

const NOTE = `---
title: Dupont
---
Before.

# Budget

See [the plan][p] and *this*.

\`\`\`md
# not a heading
[no]: https://no.example
\`\`\`

## Budget ##

| a | b |
| --- | --- |
| 1 | 2 |

[p]: https://plan.example
`;

test("Markdown: a section for each heading, with its lines, its source and its blocks", () => {
  const doc = markdownDocument("a.md", NOTE);
  expect(doc.sections).toEqual([
    { key: "", title: "a.md", level: 0, place: { startLine: 1, endLine: 5 } },
    { key: "budget", title: "Budget", level: 1, place: { startLine: 6, endLine: 14 } },
    { key: "budget-2", title: "Budget", level: 2, place: { startLine: 15, endLine: 22 } },
  ]);
  expect(doc.markdown()).toBe(NOTE);
  expect(doc.markdown("budget-2")).toMatch(/^## Budget ##\n/);
  // the properties are no content; a link finds what it names in another section
  expect(doc.blocks("").map((b) => b._type)).toEqual(["block"]);
  const [heading, text, code] = doc.blocks("budget");
  expect(heading).toMatchObject({ _type: "block", style: "h1" });
  expect(text?.markDefs).toMatchObject([{ _type: "link", href: "https://plan.example" }]);
  expect(code).toMatchObject({ _type: "code", language: "md" });
  expect(doc.blocks("budget-2").map((b) => b._type)).toEqual(["block", "table"]);
});

test("Markdown: the same content gives the same blocks, each key once", () => {
  const blocks = markdownDocument("a.md", NOTE).blocks();
  expect(markdownDocument("a.md", NOTE).blocks()).toEqual(blocks);
  expect(new Set(blocks.map((b) => b._key)).size).toBe(blocks.length);
});

test("Markdown: a fence is closed by its own kind only, and an empty text has no sections", () => {
  const doc = markdownDocument("a.md", "````\n```\n# no\n~~~\n````\n# Yes\n#hashtag\n");
  expect(doc.sections.map((s) => s.key)).toEqual(["", "yes"]);
  expect(markdownDocument("a.md", "").sections).toEqual([]);
  expect(markdownDocument("a.md", "").blocks()).toEqual([]);
});

test("keys: words of any script, numbered when they come again, never the same twice", () => {
  const key = sectionKeys();
  expect(["Смета", "A b", "A b", "A b 2", "!!", "A b"].map(key)).toEqual([
    "смета",
    "a-b",
    "a-b-2",
    "a-b-2-2",
    "section",
    "a-b-3",
  ]);
});

test("text: prose as paragraphs, code in a fence nothing in it closes, chunks with their lines", () => {
  const prose = textDocument("a.txt", "one\n\ntwo\n");
  expect(prose.sections).toEqual([
    { key: "p1", title: "a.txt", level: 0, place: { startLine: 1, endLine: 4 } },
  ]);
  expect(prose.blocks()).toHaveLength(2);
  expect(prose.markdown()).toBe("one\n\ntwo\n");
  const code = textDocument("a.ts", "const a = `\n```\n`;\n");
  expect(code.markdown()).toBe("````ts\nconst a = `\n```\n`;\n````");
  expect(code.blocks()).toMatchObject([{ _type: "code", language: "ts" }]);
  const long = textDocument("a.txt", `${"x".repeat(99)}\n`.repeat(40));
  expect(long.sections.map((s) => s.place)).toEqual([
    { startLine: 1, endLine: 15 },
    { startLine: 16, endLine: 30 },
    { startLine: 31, endLine: 41 },
  ]);
});

test("bytes: UTF-8, UTF-16 and Windows-1252; neither binary nor more than the limit", () => {
  expect(decodeText(new TextEncoder().encode("é\r\nb\rc"))).toBe("é\nb\nc");
  expect(decodeText(new Uint8Array([0xff, 0xfe, 0x61, 0, 0x62, 0]))).toBe("ab");
  expect(decodeText(new Uint8Array([0xe9]))).toBe("é");
  expect(() => decodeText(new Uint8Array([1, 0, 2]))).toThrow("not-text");
  expect(() => decodeText(new Uint8Array(2_000_001).fill(97))).toThrow("too-large");
});

test("blocks a reader makes come back as Markdown, their text escaped", () => {
  const doc = documentOf([
    {
      key: "s",
      title: "S",
      level: 1,
      place: { page: 1 },
      blocks: (key) => [
        {
          _type: "block",
          _key: key(),
          style: "normal",
          markDefs: [],
          children: [{ _type: "span", _key: key(), text: "# not *a* heading", marks: [] }],
        },
      ],
      markdown() {
        return blocksToMarkdown(doc.blocks("s"));
      },
    },
  ]);
  expect(doc.markdown()).toMatch(/^\\# not/);
  expect(markdownDocument("x.md", doc.markdown()).sections).toMatchObject([{ key: "" }]);
});

const reader = defineFragment({
  id: "test.reader",
  title: "Reader",
  requires: [],
  contributes: [
    provide(MarkdownAdapter, {
      level: "resource",
      extensions: [".doc9"],
      create: (resource) => ({
        document: async () => {
          if (resource.path.startsWith("bad")) throw new Unreadable("protected");
          return documentOf([
            {
              key: "k",
              title: "K",
              level: 1,
              place: { page: 3 },
              blocks: () => [],
              markdown: () => "read",
            },
          ]);
        },
      }),
    }),
  ],
});

test("read-document: the adapter of the file's type reads it, any other file as text", async () => {
  const { run } = await testRuntime({ fragments: [reader] });
  const write = (path: string, text: string) =>
    run(WriteFile, { uri: `resource://notes/${path}`, text });
  const read = (path: string, section?: string) =>
    run(ReadDocument, { uri: `resource://notes/${path}`, ...(section ? { section } : {}) });
  const refusal = (p: Promise<unknown>) => p.catch((e: CommandFailure) => e);
  await write("a.doc9", "x");
  await write("bad.doc9", "x");
  await write("b.csv", "1,2\n");
  await write("c.txt", "word ".repeat(MAX_ANSWER / 4));
  await write("d.bin", "a\0b");

  expect(await read("a.doc9", "k")).toEqual({
    markdown: "read",
    truncated: false,
    sections: [{ key: "k", title: "K", level: 1, place: { page: 3 } }],
  });
  expect((await read("b.csv")).markdown).toBe("```csv\n1,2\n```");
  const cut = await read("c.txt");
  expect(cut.truncated).toBe(true);
  expect(cut.markdown).toHaveLength(MAX_ANSWER);
  expect(await refusal(read("bad.doc9"))).toMatchObject({
    code: "unreadable",
    data: { reason: "protected" },
  });
  expect(await refusal(read("d.bin"))).toMatchObject({ data: { reason: "not-text" } });
  expect(await refusal(read("a.doc9", "nope"))).toMatchObject({ code: "no-section" });
  expect(await refusal(read("none.txt"))).toMatchObject({ code: "not-a-file" });
});
