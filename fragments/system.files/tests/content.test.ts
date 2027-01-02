// A file's content as a document: the readers of the library (`./content`) and the command
// `read-document` with the adapters fragments provide.

import { type CommandFailure, defineFragment, provide } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import { headingAt } from "../src/addresses.js";
import {
  MAX_ANSWER,
  MAX_SECTIONS,
  MarkdownAdapter,
  OpenResource,
  ReadDocument,
  WriteFile,
} from "../src/api.js";
import { symbolsOf } from "../src/content/code.js";
import {
  blocksToMarkdown,
  decodeText,
  documentOf,
  markdownDocument,
  readBytes,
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

test("Markdown: headings are those the blocks have", () => {
  const document = markdownDocument(
    "a.md",
    "- ```sh\n  # comment\n  ```\n\n# Real\n\nTitle\n=====\n\nSub\n---\n\n> # quoted\n\n<!--\n# hidden\n-->\n\n<pre>\n# comment\n</pre>\n\n# Last\n\n```\nopen",
  );
  expect(document.sections.map(({ title, level }) => [title, level])).toEqual([
    ["a.md", 0],
    ["Real", 1],
    ["Title", 1],
    ["Sub", 2],
    ["Last", 1],
  ]);
  for (const { key, title, level } of document.sections.slice(1))
    expect(document.blocks(key)[0]).toMatchObject({
      style: `h${level}`,
      children: [{ text: title }],
    });
});

test("Markdown: a link's address is found in another section, and is no text of a fence", () => {
  const document = markdownDocument(
    "a.md",
    '# A\n\n[the *plan*][P q] and [none]\n\n# B\n\n[p Q]: https://plan.example/a%20b "The \\"plan\\""\n\n```\n[p q]',
  );
  expect(document.blocks("a")[1]?.markDefs).toMatchObject([
    { href: "https://plan.example/a%20b", title: 'The "plan"' },
  ]);
  expect(document.blocks("b").at(-1)).toMatchObject({ code: "[p q]" });
});

test("crafted text is read in time, or refused", () => {
  // each text by itself, in the time this thread computes: the clock also counts the tests that
  // run beside it, and on a busy build machine passed a limit five times the worst text's 2 seconds
  const spent = () => process.threadCpuUsage().user / 1000;
  let start = spent();
  const inTime = () => {
    expect(spent() - start).toBeLessThan(10_000);
    start = spent();
  };
  for (const text of [
    `#${" ".repeat(500_000)}\u2028`,
    `${"`".repeat(500_000)}\u2028`,
    "[".repeat(500_000),
    "[a](".repeat(100_000),
    `# ${"x".repeat(1_000_000)}`,
  ]) {
    expect(markdownDocument("a.md", text).sections.length).toBeGreaterThan(0);
    inTime();
  }
  const many = markdownDocument(
    "a.md",
    Array.from(
      { length: 3000 },
      (_, i) => `# ${i}\n\n[${i}]\n\n[${i}]: https://a.example/${i}`,
    ).join("\n\n"),
  );
  expect(many.blocks()).toHaveLength(6000);
  inTime();
  expect(markdownDocument("a.md", `# ${"x".repeat(1000)}`).sections[0]?.title).toHaveLength(300);
  const table = `${"a|".repeat(200)}\n${"-|".repeat(200)}\n${"a\n".repeat(330)}\n`;
  for (const text of [
    table.repeat(1000),
    `${">".repeat(99)}a\n${"a\n".repeat(900_000)}`,
    "#\n".repeat(900_000),
  ]) {
    expect(() => markdownDocument("a.md", text)).toThrow(Unreadable);
    inTime();
  }
  const nested = (depth: number) =>
    `${">".repeat(depth)}a\n${`<z${" b".repeat(8)}\n`.repeat(98_000)}`;
  expect(() => markdownDocument("a.md", nested(99))).toThrow(Unreadable);
  expect(markdownDocument("a.md", nested(20)).sections).toHaveLength(1);
  inTime();
  // its source is read, and only turning it into blocks is refused
  for (const line of [
    "[a](b) ".repeat(10_000),
    "a.com ".repeat(30_000),
    "a@b.co ".repeat(30_000),
    "*a ".repeat(30_000) + "a* ".repeat(30_000),
    "*[a](b) ".repeat(20_000) + "a* ".repeat(20_000),
    `[a]: ${"b".repeat(1900)}\n\n${"[a] ".repeat(50_000)}`,
    `a://${"\\".repeat(200_000)}`,
    "# a\n".repeat(50_000),
    `(data:${"a.co,".repeat(20_000)}`,
    `|a|\n|-|\n${`|${"a.co ".repeat(20)}|\n`.repeat(19_000)}`,
    `${"a.co ".repeat(40)}\n\n`.repeat(9900),
  ]) {
    const document = markdownDocument("a.md", line);
    expect(document.markdown()).toBe(line);
    expect(() => document.blocks()).toThrow(Unreadable);
    inTime();
  }
  // under the limits
  for (const line of ["[a](b) ".repeat(1300), "a.com ".repeat(5000), "# a\n".repeat(4900)]) {
    expect(markdownDocument("a.md", line).blocks().length).toBeGreaterThan(0);
    inTime();
  }
  expect(markdownDocument("a.md", "\\[".repeat(2500)).blocks()).toHaveLength(1);
  expect(() => markdownDocument("a.md", "\\[".repeat(500_000)).blocks()).toThrow(Unreadable);
  const shared = `[a]: http://a.example/${"x".repeat(1900)}\n\n${"# h\n[a]\n".repeat(4900)}`;
  expect(() => markdownDocument("a.md", shared).blocks()).toThrow(Unreadable);
  inTime();
  const said = (text: string) => () =>
    blocksToMarkdown([{ _type: "block", _key: "a", children: [{ _type: "span", text }] }]);
  expect(said(`${"\\".repeat(200_000)}.`)).toThrow(Unreadable);
  expect(said(`${"\\".repeat(900)}x.`.repeat(2000))).toThrow(Unreadable);
  expect(said("*_[`".repeat(490_000))).toThrow(Unreadable);
  inTime();
}, 90_000);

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

test("code: a section for each symbol at the top level, with its comment, by its name", () => {
  const sections = (name: string, text: string) =>
    textDocument(name, text).sections.map((s) => [s.key, s.place.startLine, s.place.endLine]);
  const text = [
    "// What it does.",
    'import { a } from "./a.js";',
    "",
    "/** The most. */",
    "export const MAX = 3;",
    "",
    "const text = `",
    "const no = 1;",
    "`;",
    "export function sum(a: number): number;",
    "export function sum(a: string): number;",
    "export function sum(a: unknown) {",
    "  const inner = /[`{]/;",
    "  return 1;",
    "}",
    "sum(2);",
    "",
    "@decorated",
    "export abstract class Shape {}",
    "class p1 {}",
    "namespace Shape {}",
    "export default defineFragment({",
    "  id,",
    "});",
  ].join("\n");
  expect(sections("a.ts", text)).toEqual([
    ["p1", 1, 3],
    ["MAX", 4, 5],
    ["text", 7, 9],
    ["sum", 10, 16],
    ["Shape", 18, 19],
    ["p1-1", 20, 20],
    ["Shape-2", 21, 21],
    ["default", 22, 24],
  ]);
  const sum = textDocument("a.ts", text);
  expect(sum.sections[3]).toMatchObject({ title: "sum", level: 0, code: true });
  expect(sum.markdown("MAX")).toBe("```ts\n/** The most. */\nexport const MAX = 3;\n```");
  // brackets that do not close: by the starts of the lines alone
  expect(sections("a.js", "function a() {\n  (\n}\nfunction b() {}\n").map(([k]) => k)).toEqual([
    "a",
    "b",
  ]);
  // data is no code, and a file of a thousand symbols is cut in chunks
  expect(sections("a.css", "class a {}\n")).toEqual([["p1", 1, 2]]);
  expect(sections("a.ts", "const a = 1;\nconst b = 2;\n".repeat(400))[0]?.[0]).toBe("p1");
});

test.each([
  [
    "a.py",
    "import os\n\n@cached\ndef load(x):\n    def inner(): pass\n\nclass Repo(Base):\n    pass\n\nasync def go(): ...\n",
    ["p1", "load", "Repo", "go"],
  ],
  [
    "a.go",
    "package a\n\n// Repo is one.\ntype Repo struct {\n}\n\nfunc (r *Repo) Load(x int) error {\n}\n\nfunc New() {}\n",
    ["p1", "Repo", "Load", "New"],
  ],
  [
    "a.rs",
    "use a;\n\n#[derive(Debug)]\npub(crate) struct Repo<T> {\n}\n\nimpl<T> Repo<T> {\n}\n\npub async unsafe fn go() {}\n",
    ["p1", "Repo", "go"],
  ],
  [
    "A.java",
    "package a;\n\n/** One. */\n@Entity\npublic final class A {\n  void b() {}\n}\ninterface B {}\n",
    ["p1", "A", "B"],
  ],
  [
    "a.c",
    '#include "a.h"\n\nstatic int count;\n\nstatic char *name_of(int a) {\n  return f(a);\n}\n\nint main(void)\n{\n}\n',
    ["p1", "name_of", "main"],
  ],
  [
    "a.sh",
    "set -e\nbuild() {\n  if (true); then a; fi\n}\nfunction clean {\n}\nbuild\n",
    ["p1", "build", "clean"],
  ],
  ["a.rb", "require 'a'\n\nmodule Works\nend\n\ndef self.go\nend\n", ["p1", "Works", "self.go"]],
  [
    "a.sql",
    "CREATE TABLE IF NOT EXISTS met (name text);\n\ncreate or replace view seen as select 1;\n",
    ["met", "seen"],
  ],
  ["a.kt", "package a\n\ndata class A(val b: Int)\n\nfun go() {}\n", ["p1", "A", "go"]],
])("code: the symbols of %s", (name, text, keys) => {
  expect(textDocument(name, text).sections.map((s) => s.key)).toEqual(keys);
});

test("a long line of code is read in no time, whatever it holds", () => {
  const start = performance.now();
  for (const line of [
    "const ".repeat(50_000),
    "a(".repeat(100_000),
    `/${"[".repeat(100_000)}`,
    "x`${".repeat(50_000),
    "* ".repeat(100_000),
    "a::".repeat(60_000),
  ])
    for (const name of ["a.ts", "a.c", "a.sh"]) textDocument(name, `${line}\n${line}`);
  expect(performance.now() - start).toBeLessThan(2000);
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
    sectionCount: 1,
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

test("open: says where the section asked for is; an unknown one, or a file that can't be read, opens", async () => {
  const { run } = await testRuntime({ fragments: [reader] });
  const open = async (path: string, section: string) => {
    const { surfaceId, ...rest } = await run(OpenResource, {
      uri: `resource://notes/${path}`,
      section,
    });
    expect(surfaceId).toContain(path);
    return rest;
  };
  for (const path of ["a.doc9", "bad.doc9"])
    await run(WriteFile, { uri: `resource://notes/${path}`, text: "x" });
  expect(await open("a.doc9", "k")).toEqual({ place: { page: 3 } });
  expect(await open("a.doc9", "nope")).toEqual({});
  expect(await open("bad.doc9", "k")).toEqual({});
});

test("read-document: a long list of sections is cut, and a large file is not read at all", async () => {
  const outline = provide(MarkdownAdapter, {
    level: "resource",
    extensions: [".long"],
    create: () => ({
      document: async () =>
        documentOf(
          Array.from({ length: MAX_SECTIONS + 5 }, (_, i) => ({
            ...{ key: `s${i}`, title: "S", level: 1, place: {} },
            blocks: () => [],
            markdown: () => `${i}`,
          })),
        ),
    }),
  });
  const { run } = await testRuntime({
    fragments: [defineFragment({ id: "test.long", contributes: [outline] })],
  });
  await run(WriteFile, { uri: "resource://notes/a.long", text: "x" });
  const long = await run(ReadDocument, { uri: "resource://notes/a.long" });
  expect(long.sections).toHaveLength(MAX_SECTIONS);
  expect(long.sectionCount).toBe(MAX_SECTIONS + 5);
  const last = `s${MAX_SECTIONS + 4}`;
  expect(
    (await run(ReadDocument, { uri: "resource://notes/a.long", section: last })).markdown,
  ).toBe(`${MAX_SECTIONS + 4}`);

  let read = false;
  const content = {
    files: { stats: async () => ({ kind: "file", size: 1e10 }) },
    path: "/a",
    bytes: async () => {
      read = true;
    },
  };
  await expect(readBytes(content as never)).rejects.toThrow(Unreadable);
  expect(read).toBe(false);
});

test("read-document: a file hidden from the caller is not there, however its address is written", async () => {
  const s = await testRuntime();
  await s.run(WriteFile, { uri: "resource://notes/private/plan.md", text: "SECRET" });
  await s.api("share", "bob", "editor");
  await s.api("setRules", [{ path: "resource://notes/private", mode: "hidden", user: "bob" }]);
  const bob = await s.h.login("bob");
  for (const uri of ["resource://notes/private/plan.md", "resource://notes/pri\tvate/plan.md"]) {
    const { status, value } = await s.request(ReadDocument, { uri }, bob);
    expect(status, uri).not.toBe(200);
    expect(value, uri).toBeUndefined();
  }
});

test("a picture kept in the note itself is in its blocks", () => {
  const data = `data:image/png;base64,${"iVBO/+".repeat(800_000)}`;
  for (const text of [`![][one]\n\n# Pictures\n\n[one]: <${data}>\n`, `![](${data})\n`]) {
    const [first] = markdownDocument("a.md", text).blocks();
    expect(JSON.stringify(first)).toContain(data);
  }
  // HTML is left out, and the text around it is kept
  const [first] = markdownDocument("a.md", `Text <img src="${data}" width="300"> after\n`).blocks();
  expect(JSON.stringify(first)).toMatch(/Text .*after/);
}, 30_000); // three texts of 5 MB: seconds of parsing, more on a busy machine

test("a section's key finds its heading again, one of the same title too", () => {
  const titles = ["Budget", "Rooms", "Budget"];
  expect(["budget", "budget-2", "budget-3", ""].map((key) => headingAt(key, titles))).toEqual([
    0, 2, -1, -1,
  ]);
});

test("a script of many slashes takes no more time than another", () => {
  const started = Date.now();
  symbolsOf([`x=${"[/".repeat(200_000)}`], "js");
  expect(Date.now() - started).toBeLessThan(2000);
});

test("a file's bytes are read by ranges, no further than its end", async () => {
  const { run, api } = await testRuntime();
  const uri = "resource://notes/a.txt";
  await run(WriteFile, { uri, text: "0123456789" });
  const part = async (start: number, length: number) => {
    const { bytes, size } = (await api("readContent", uri, { start, length })) as {
      bytes: Uint8Array;
      size: number;
    };
    return [new TextDecoder().decode(bytes), size];
  };
  expect(await part(2, 3)).toEqual(["234", 10]);
  expect(await part(8, 100)).toEqual(["89", 10]);
  expect(await part(10, 5)).toEqual(["", 10]);
});
