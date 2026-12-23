// @vitest-environment jsdom
// The outline an editor gives its page, read from the text's syntax: what it lists in each
// language, and that it follows typing and the cursor.

import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import type { DocumentOutline, OutlineEntry } from "@statewalker/core.sdk/client";
import { expect, test, vi } from "vitest";
import { createCodeEditor, languageOf } from "../src/code-editor.js";
import { entryAt, MAX_ENTRIES, outlineOf } from "../src/outline.js";

const MODES = {
  markdown: markdown({ base: markdownLanguage }),
  typescript: javascript({ typescript: true, jsx: true }),
  json: json(),
  css: css(),
  html: html(),
};
const read = (language: keyof typeof MODES, text: string) => {
  const outline = outlineOf(language, MODES[language].language.parser.parse(text), text);
  if (!outline) throw new Error("no outline");
  return outline;
};
/** An outline as indented lines: "label kind". */
const lines = (entries: readonly OutlineEntry[], indent = ""): string[] =>
  entries.flatMap((e) => [
    `${indent}${e.label}${e.kind ? ` ${e.kind}` : ""}`,
    ...lines(e.children ?? [], `${indent}  `),
  ]);

test("Markdown: headings under those above them, not a comment in code nor a front matter", () => {
  const text =
    "---\ntitle: Plan\n---\n\n# A *b* [link](x) `c` ##\n\n```sh\n# not one\n```\n\n### Deep\n\nSet\n---\n\n> ## Quoted\n\n# A *b* [link](x) `c`\n";
  const outline = read("markdown", text);
  expect(lines(outline.entries)).toEqual([
    "A b link c",
    "  Deep",
    "  Set",
    "  Quoted",
    "A b link c",
  ]);
  expect(new Set(outline.extents.map((e) => e.id)).size).toBe(5);
  expect(entryAt(outline, text.indexOf("not one"))).toBe(outline.extents[0]?.id);
  expect(entryAt(outline, 2)).toBeUndefined();
  expect(entryAt(outline, text.length)).toBe(outline.extents[4]?.id);
});

test("TypeScript: declarations, their members, and functions held by constants", () => {
  const text = `export class Shop extends Base { static open = 1; #till; get sum() { return 1 } sell(item) { const n = 1 } }
export default function () {}
export const add = (a) => { const local = 1; const inner = () => 2 }, { x } = q, LIMIT = 3;
interface Item { name: string; price(): number }
type Id = string; enum Size { S, M } namespace N { function k() {} }
test("x", () => { function helper() {} });`;
  expect(lines(read("typescript", text).entries)).toEqual([
    "Shop class",
    "  open property",
    "  #till property",
    "  sum get",
    "  sell method",
    "default function",
    "add function",
    "  inner function",
    "LIMIT const",
    "Item interface",
    "  name property",
    "  price method",
    "Id type",
    "Size enum",
    "N namespace",
    "  k function",
    "helper function",
  ]);
});

test("the cursor in a function held by a constant is in its entry", () => {
  const text = "const add = (a) => {\n  const sum = () => a;\n  return HERE;\n};\nconst last = 1;";
  const outline = read("typescript", text);
  const at = (words: string) => entryAt(outline, text.indexOf(words));
  expect(at("HERE")).toBe(outline.entries[0]?.id);
  expect(at("a;")).toBe(outline.entries[0]?.children?.[0]?.id);
  expect(at("last = 1")).toBe(outline.entries[1]?.id);
});

test("JSON's keys, a stylesheet's rules and a page's elements", () => {
  expect(lines(read("json", '{"a": {"b": 1}, "l": [1, {"c": 2}, []]}').entries)).toEqual([
    "a",
    "  b",
    "l",
    "  [1]",
    "    c",
    "  [2]",
  ]);
  expect(
    lines(
      read(
        "css",
        "@import 'x'; a.b,\n c { color: red } @media (x) { d { } } @keyframes k { from {} } @font-face { }",
      ).entries,
    ),
  ).toEqual(["a.b, c", "(x) @media", "  d", "k @keyframes", "@font-face"]);
  expect(lines(read("html", "<div id=a class='b c'><p>x</p><br></div>").entries)).toEqual([
    "div#a.b.c",
    "  p",
    "  br",
  ]);
});

test("a long document lists its first entries, and says there are more", () => {
  for (const [language, text] of [
    ["markdown", "# a\n\n".repeat(MAX_ENTRIES + 1)],
    ["css", "a {}\n".repeat(MAX_ENTRIES + 1)],
  ] as const) {
    const outline = read(language, text);
    expect(outline.extents.length).toBe(MAX_ENTRIES);
    expect(outline.more).toBe(true);
  }
});

// jsdom measures no text
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

test("an editor tells its outline as one types and moves, and goes to an entry", async () => {
  const parent = document.createElement("div");
  document.body.append(parent);
  let outline: DocumentOutline | undefined;
  const editor = createCodeEditor(
    parent,
    "# One\n\ntext\n\n## Two\n",
    languageOf("a.md"),
    { onChange: () => undefined },
    {
      outline(o) {
        outline = o;
      },
    },
  );
  await vi.waitFor(() => expect(lines(outline?.entries ?? [])).toEqual(["One", "  Two"]));
  const [one] = outline?.entries ?? [];
  const two = one?.children?.[0]?.id as string;
  expect(outline?.active).toBe(one?.id);

  outline?.go(two);
  expect(editor.view.state.selection.main.head).toBe("# One\n\ntext\n\n".length);
  expect(outline?.active).toBe(two);

  // typed before the outline is read again: still goes to the heading, where it is now
  editor.view.dispatch({ changes: { from: 0, insert: "# Zero\n\n" } });
  outline?.go(one?.id as string);
  expect(editor.view.state.selection.main.head).toBe("# Zero\n\n".length);
  await vi.waitFor(() => expect(lines(outline?.entries ?? [])).toEqual(["Zero", "One", "  Two"]));
  editor.dispose();
});

test("an editor in a tab behind another, out of the document, has its outline too", async () => {
  let outline: DocumentOutline | undefined;
  const editor = createCodeEditor(
    document.createElement("div"),
    "# One\n",
    languageOf("a.md"),
    { onChange: () => undefined },
    {
      outline(o) {
        outline = o;
      },
    },
  );
  await vi.waitFor(() => expect(lines(outline?.entries ?? [])).toEqual(["One"]));
  editor.dispose();
});

test("a plain text has no outline", async () => {
  expect(outlineOf("plaintext", MODES.json.language.parser.parse("1"), "1")).toBeUndefined();
});
