// @vitest-environment jsdom
// Links and pictures as they are typed: what is offered, and what the one chosen writes.

import { CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { markdown } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { expect, test } from "vitest";
import { linkSource } from "../src/linking.js";

const paths = [
  "notes/today.md",
  "notes/Costs (roof).md",
  "cabin/diary.md",
  "cabin/cabin.png",
  "data/plan.pdf",
];
const context = {
  run: (async (id: string) =>
    id.endsWith("/outline")
      ? [{ level: 1, text: "First day" }]
      : { projects: [{ uri: "resource://notes", paths }] }) as never,
};

/** What is offered at `|`, and the text once the first is chosen. */
async function typing(text: string) {
  const at = text.indexOf("|");
  const doc = text.replace("|", "");
  const state = EditorState.create({
    doc,
    selection: { anchor: at },
    extensions: [markdown()],
  });
  const view = new EditorView({ state });
  const got = (await linkSource(
    "resource://notes/notes/today.md",
    context,
  )(new CompletionContext(state, at, false))) as CompletionResult | null;
  const labels = got?.options.map((o) => o.label) ?? [];
  const first = got?.options[0];
  if (got && typeof first?.apply === "function") first.apply(view, first, got.from, at);
  const after = view.state.doc.toString();
  view.destroy();
  return { labels, after };
}

test("[[ offers notes and files, and writes a Markdown link", async () => {
  expect(await typing("See [[dia|]].")).toEqual({
    labels: ["diary"],
    after: "See [diary](../cabin/diary.md).",
  });
  expect((await typing("[[costs|")).after).toBe("[Costs (roof)](Costs%20%28roof%29.md)");
});

test("after # the headings: of the note named, or of this one", async () => {
  expect((await typing("[[diary#fir|]]")).after).toBe("[First day](../cabin/diary.md#first-day)");
  expect((await typing("# Big *plans*\n\n[[#|]]")).after).toContain("[Big plans](#big-plans)");
});

test("![ offers pictures alone", async () => {
  expect(await typing("![|]")).toEqual({
    labels: ["cabin.png"],
    after: "![cabin](../cabin/cabin.png)",
  });
});

test("where an address stands: the words stay, a web address is left alone", async () => {
  expect((await typing("the [old diary](dia|)")).after).toBe("the [old diary](../cabin/diary.md)");
  expect((await typing("![](|)")).after).toBe("![cabin](../cabin/cabin.png)");
  expect((await typing("[a](https://ex|)")).labels).toEqual([]);
});

test("nothing in code, nor in plain words", async () => {
  expect((await typing("`[[dia|`")).labels).toEqual([]);
  expect((await typing("```\n[[dia|\n```")).labels).toEqual([]);
  expect((await typing("diary|")).labels).toEqual([]);
});
