// @vitest-environment jsdom
// Every element of a note, written in this editor and in the Markdown editor: by the tools of the
// same names, by what is typed, and from the list of blocks. The same content is the same Markdown.

import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { EditorTool } from "@statewalker/core.sdk/client";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { turnInto } from "../client/blocks.js";
import { readDocument, writeDocument } from "../client/document.js";
import { opened } from "./opened.js";

/** The Markdown editor's tools: read from its fragment, which exports none. */
const FORMATTING = new URL("../../org.statewalker.markdown/src/formatting.ts", import.meta.url);
const { formatting } = (await import(FORMATTING.pathname)) as {
  formatting(view: () => EditorView): EditorTool[];
};

/** What is done in either editor: a tool used, or words typed where the cursor is then. */
type Step = { use: string } | { type: string } | { select: number };

/** The text the Markdown editor has after `steps`. */
function inMarkdown(steps: readonly Step[]) {
  const view = new EditorView({ state: EditorState.create({ doc: "" }) });
  const tools = formatting(() => view);
  for (const step of steps) {
    const { head } = view.state.selection.main;
    if ("use" in step) tools.find((tool) => tool.id === step.use)?.run?.();
    else if ("select" in step)
      view.dispatch({ selection: EditorSelection.single(head - step.select, head) });
    else view.dispatch(view.state.replaceSelection(step.type));
  }
  const text = view.state.doc.toString();
  view.destroy();
  return `${text.trimEnd()}\n`;
}

/** This editor has `text` after them. */
async function inRichText(steps: readonly Step[], text: string) {
  const note = await opened("");
  await note.send({ type: "focus" });
  for (const step of steps) {
    if ("use" in step) await note.use(step.use);
    else if ("type" in step) await note.type(step.type);
    else
      for (let i = 0; i < step.select; i++) {
        const { selection } = note.snapshot();
        await note.send({
          type: "select",
          at: {
            anchor: { ...selection?.anchor, offset: (selection?.anchor.offset ?? 0) - 1 },
            focus: selection?.focus,
          } as never,
        });
      }
  }
  await note.becomes(text);
}

const use = (id: string): Step => ({ use: id });
const type = (text: string): Step => ({ type: text });
const select = (letters: number): Step => ({ select: letters });

describe("a tool makes the Markdown the Markdown editor's tool of that name makes", () => {
  const made: [string, readonly Step[], string][] = [
    ["a paragraph", [type("Words.")], "Words.\n"],
    ...[1, 2, 3, 4, 5, 6].map((n): [string, readonly Step[], string] => [
      `a title of level ${n}`,
      [use(`heading-${n}`), type("Roof")],
      `${"#".repeat(n)} Roof\n`,
    ]),
    ["bold words", [type("one two"), select(3), use("bold")], "one **two**\n"],
    ["italic words", [type("one two"), select(3), use("italic")], "one _two_\n"],
    ["struck words", [type("one two"), select(3), use("strikethrough")], "one ~~two~~\n"],
    ["code in a line", [type("one two"), select(3), use("code")], "one `two`\n"],
    ["a bulleted list", [use("bulleted-list"), type("one")], "- one\n"],
    ["a numbered list", [use("numbered-list"), type("one")], "1. one\n"],
    ["a task list", [use("task-list"), type("one")], "- [ ] one\n"],
    ["a quote", [use("quote"), type("said")], "> said\n"],
    ["simple code", [type("Before"), use("code-block")], "Before\n\n```\n\n```\n"],
    ["a live cell", [type("Before"), use("cell")], "Before\n\n```js cell\n\n```\n"],
    ["a rule", [type("Before"), use("rule")], "Before\n\n---\n"],
    ...["note", "tip", "important", "warning", "caution"].map(
      (tone): [string, readonly Step[], string] => [
        `a special block: ${tone}`,
        [type("Before"), use(tone), type("Mind this")],
        `Before\n\n> [!${tone.toUpperCase()}]\n> Mind this\n`,
      ],
    ),
    [
      "a table",
      [type("Before"), use("table"), type("Name")],
      "Before\n\n| Name |  |\n| --- | --- |\n|  |  |\n|  |  |\n",
    ],
  ];
  test.each(made)("%s", async (_name, steps, text) => {
    expect(inMarkdown(steps)).toBe(text);
    await inRichText(steps, text);
  });
});

describe("what is typed makes the element, as in a Markdown file", () => {
  test.each([
    ["a title", "# Roof", "# Roof\n"],
    ["a smaller title", "### Roof", "### Roof\n"],
    ["a list", "- one\ntwo", "- one\n- two\n"],
    ["a numbered list", "1. one\ntwo", "1. one\n2. two\n"],
    ["a task", "[ ] one", "- [ ] one\n"],
    ["a quote", "> said", "> said\n"],
    ["bold words", "one **two** three", "one **two** three\n"],
    ["code in a line", "one `two` three", "one `two` three\n"],
    ["a special block", "> [!WARNING]\nMind this", "> [!WARNING]\n> Mind this\n"],
    ["a special block's two paragraphs", "> [!TIP]\none\ntwo", "> [!TIP]\n> one\n>\n> two\n"],
    ["text after a special block", "> [!TIP]\none\n\nafter", "> [!TIP]\n> one\n\nafter\n"],
    ["simple code", "```yaml\n", "```yaml\n\n```\n"],
    ["a live cell", "```js cell\n", "```js cell\n\n```\n"],
  ])("%s", async (_name, typed, text) => {
    const note = await opened("");
    await note.send({ type: "focus" });
    await note.type(typed);
    await note.becomes(text);
  });
});

/** A note with every element: what each is written as when a person wrote it by hand. */
const EVERYTHING: Record<string, string> = {
  "titles of all levels": "# One\n\n## Two\n\n### Three\n\n#### Four\n\n##### Five\n\n###### Six\n",
  "a paragraph with marks and a link":
    "Some **bold**, _italic_, ~~struck~~ and `code` words, [a note](notes/a.md) too.\n",
  "a list in a list": "- one\n  - inner\n    - deeper\n- two\n",
  "a numbered list in a list": "1. one\n   - inner\n2. two\n",
  "a task list": "- [ ] to do\n- [x] done\n",
  "a quote": "> said\n",
  "a table with alignment": "| Name | Cost |\n| --- | ---: |\n| Lamp | 12 |\n| Desk | 90 |\n",
  "a picture": "![The plan](plan.png)\n",
  "simple code": "```ts\nconst one = 1;\n```\n",
  "a live cell": "```js cell\n1 + 1\n```\n",
  "a pinned cell": "```js cell echo\n1 + 1\n```\n",
  "a hidden cell": "```js cell hidden\nconst rate = 2;\n```\n",
  "a rule": "---\n",
  "a special block of each kind": ["NOTE", "TIP", "IMPORTANT", "WARNING", "CAUTION"]
    .map((tone) => `> [!${tone}]\n> Mind **this**.\n`)
    .join("\n"),
  "a special block with a list and code":
    "> [!WARNING]\n> Before:\n>\n> - one\n> - two\n>\n> ```sh\n> run it\n> ```\n",
};

describe("an element written anew from its blocks is spelled as it was", () => {
  test.each(Object.entries(EVERYTHING))("%s", (_name, text) => {
    const { blocks } = readDocument(text);
    // no text is known of them: each is written from what it holds
    expect(writeDocument(readDocument(""), blocks)).toBe(text);
  });

  test("all of them in one note, opened and edited at its end", async () => {
    const all = Object.values(EVERYTHING).join("\n");
    const note = await opened(all);
    await note.send({ type: "focus" });
    await note.becomes(all);
    const last = note.value().at(-1);
    const point = { path: [{ _key: last?._key ?? "" }], offset: 0 };
    await note.send({
      type: "insert.block",
      block: { _type: "block", style: "normal", children: [{ _type: "span", text: "End" }] },
      placement: "after",
      select: "end",
      at: { anchor: point, focus: point },
    } as never);
    await note.becomes(`${all}\nEnd\n`);
  });
});

test("the list of blocks after a / inserts what is chosen", async () => {
  const note = await opened("");
  await note.send({ type: "focus" });
  await note.type("/warn");
  const option = await screen.findByRole("option", { name: /Warning/ });
  await act(async () => fireEvent.mouseDown(option));
  await act(async () => fireEvent.click(option));
  await note.type("Hot");
  await note.becomes("> [!WARNING]\n> Hot\n");
});

test("a block is moved, copied and taken away by its tools", async () => {
  const note = await opened("# Roof\n\none\n\ntwo\n");
  await note.send({ type: "focus" });
  await waitFor(() => expect(note.go()).toBeTruthy());
  await act(async () => note.go()?.({ startLine: 5 }));
  await note.use("move-up");
  await note.becomes("# Roof\n\ntwo\n\none\n");
  await note.use("duplicate");
  await note.becomes("# Roof\n\ntwo\n\ntwo\n\none\n");
  await note.use("delete-block");
  await note.becomes("# Roof\n\ntwo\n\none\n");
});

describe("several blocks turned into one kind keep what it cannot hold", () => {
  const TABLE = "| A | B |\n| --- | --- |\n| c | d |\n";
  const CODE = "```js\nkeep()\n```\n";
  const said = (word: string) => `> [!NOTE]\n> ${word}\n`;
  const fence = (word: string) => `\`\`\`\n${word}\n\`\`\`\n`;
  test.each([
    ["a table", TABLE, "note", said],
    ["a picture", "![x](x.png)\n", "note", said],
    ["a special block", "> [!TIP]\n> inner\n", "note", said],
    ["a table", TABLE, "code-block", fence],
    ["code", CODE, "code-block", fence],
    ["words with a picture", "see ![x](x.png) here\n", "code-block", fence],
  ])("%s: %s as %s", async (_name, between, kind, as) => {
    const note = await opened(`one\n\n${between}\ntwo\n`);
    const paths = note.value().map((block) => [{ _key: block._key }]);
    await act(async () => turnInto(note.editor(), note.page, paths, kind));
    await note.becomes(`${as("one")}\n${between}\n${as("two")}`);
    await note.use("undo");
    await note.becomes(`one\n\n${between}\ntwo\n`);
  });

  test("what it can hold beside one another becomes one", async () => {
    const note = await opened(`one\n\n${CODE}\ntwo\n`);
    const paths = note.value().map((block) => [{ _key: block._key }]);
    await act(async () => turnInto(note.editor(), note.page, paths, "note"));
    await note.becomes("> [!NOTE]\n> one\n>\n> ```js\n> keep()\n> ```\n>\n> two\n");
  });
});

test("a dragged block lands between blocks as it was written, within a special block too", async () => {
  // the list is written as this editor would not
  const note = await opened("# Roof\n\n* one\n\n> [!TIP]\n> Inside\n\nlast\n");
  const point = (...keys: string[]) => ({
    path: [{ _key: keys[0] }, "children", { _key: keys[1] }],
    offset: 2,
  });
  const at = (text: string) => {
    const find = (blocks: readonly unknown[]): { path: unknown[]; offset: number } | undefined => {
      for (const block of blocks as Record<string, never>[]) {
        const {
          _key,
          children = [],
          content = [],
        } = block as never as {
          _key: string;
          children: { _key: string; text: string }[];
          content: unknown[];
        };
        const child = children.find((c) => c.text === text);
        if (child) return point(_key, child._key);
        const within = find(content);
        if (within) return { ...within, path: [{ _key }, "content", ...within.path] };
      }
      return undefined;
    };
    const found = find(note.value());
    return { anchor: found, focus: found };
  };
  const drop = (from: string, to: string, block: "start" | "end") =>
    note.send({
      type: "drag.drop",
      originEvent: { dataTransfer: new Map() },
      dragOrigin: { selection: at(from) },
      position: { block, isEditor: false, isContainer: false, selection: at(to) },
    } as never);
  await drop("one", "Roof", "start");
  await note.becomes("* one\n\n# Roof\n\n> [!TIP]\n> Inside\n\nlast\n");
  await drop("last", "Inside", "end");
  await note.becomes("* one\n\n# Roof\n\n> [!TIP]\n> Inside\n>\n> last\n");
  await note.use("undo");
  await note.becomes("* one\n\n# Roof\n\n> [!TIP]\n> Inside\n\nlast\n");
});
