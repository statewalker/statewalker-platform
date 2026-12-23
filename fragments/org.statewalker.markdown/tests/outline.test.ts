// @vitest-environment jsdom
// The editor's outline: going to a heading moves the source's cursor there and shows the same
// heading in the preview, also below a front matter, which the preview draws as one more.

import type { DocumentOutline } from "@statewalker/core.sdk/client";
import { afterEach, expect, test, vi } from "vitest";
import { MARKDOWN_EDITOR } from "../src/api.js";
import { activate } from "../src/client.js";

// jsdom measures no text
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

afterEach(() => {
  document.body.innerHTML = "";
});

const TEXT = "# Plan\n\ntext\n\n## Goals\n\ntext\n\n## Tools\n";

test.each([
  ["a note", TEXT],
  ["a note with a front matter", `---\ntitle: Plan\n---\n\n${TEXT}`],
])("%s: a heading in the source and in the preview", async (_, text) => {
  // biome-ignore lint/suspicious/noExplicitAny: the renderer's factory, as the page calls it
  let create: any;
  activate({
    define: (name: string, f: unknown) => {
      if (name === MARKDOWN_EDITOR) create = f;
    },
  } as never);
  const outline = vi.fn<(o: DocumentOutline) => void>();
  const context = { write: vi.fn(), action: vi.fn(), run: vi.fn(), content: {}, outline };
  const editor = create({ uri: "resource://notes/a.md", text }, context);
  document.body.append(editor.element);
  const shown: string[] = [];
  Element.prototype.scrollIntoView = function () {
    shown.push(this.textContent ?? "");
  };
  await vi.waitFor(() => expect(outline.mock.lastCall?.[0].entries).toHaveLength(1));
  const [plan] = outline.mock.lastCall?.[0].entries ?? [];
  expect(plan?.label).toBe("Plan");
  for (const entry of [plan, ...(plan?.children ?? [])]) {
    outline.mock.lastCall?.[0].go(entry?.id ?? "");
    expect(shown.at(-1)).toBe(entry?.label);
    expect(editor.element.querySelector(".cm-activeLine")?.textContent).toMatch(
      new RegExp(`^#+ ${entry?.label}$`),
    );
  }
  editor.dispose();
});
